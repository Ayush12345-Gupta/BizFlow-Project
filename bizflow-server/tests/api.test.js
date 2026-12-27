import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import request from 'supertest';
import mongoose from 'mongoose';

process.env.NODE_ENV = 'test';
process.env.MONGO_URI = process.env.TEST_MONGO_URI || 'mongodb://127.0.0.1:27017/bizflow_test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'bizflow_test_secret_key_1234567890';
process.env.UPLOAD_DIR = 'uploads-test';

const { app } = await import('../server.js');
const { default: User } = await import('../models/User.js');
const { default: Application } = await import('../models/Application.js');
const { default: Notification } = await import('../models/Notification.js');
const { default: AuditLog } = await import('../models/AuditLog.js');
const {
  createApplicationWithUniqueNumber,
  createComplianceForApprovedApplication,
  RENEWAL_PURPOSE,
} = await import('../services/applicationService.js');
const { cleanupOldNotifications, cleanupOldAuditLogs } = await import('../services/retentionService.js');
const { safeUploadPath } = await import('../services/documentService.js');
const { validateEnv } = await import('../config/env.js');

const PDF_BUFFER = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF');
const PNG_BUFFER = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082', 'hex');

function addYearToDateOnly(value) {
  const [year, month, day] = String(value).split('-').map(Number);
  return new Date(Date.UTC(year + 1, month - 1, day)).toISOString().slice(0, 10);
}

const uploadDir = path.resolve(process.cwd(), process.env.UPLOAD_DIR);

const state = {};

const ISOLATED_TEST_DB_PATTERN = /(^|_)test($|_)/i;

before(async () => {
  await mongoose.connect(process.env.MONGO_URI);
  if (!ISOLATED_TEST_DB_PATTERN.test(mongoose.connection.name) || mongoose.connection.name.toLowerCase() === 'bizflow') {
    const databaseName = mongoose.connection.name;
    await mongoose.disconnect();
    throw new Error(`Refusing to run destructive tests against non-isolated database "${databaseName}". Point TEST_MONGO_URI (or MONGO_URI in tests) at an isolated *_test database.`);
  }
  await mongoose.connection.dropDatabase();
  await Promise.all(Object.values(mongoose.models).map((model) => model.init()));

  state.admin = await User.create({
    name: 'Test Administrator',
    email: 'admin@test.local',
    password: 'Admin@12345',
    role: 'admin',
    accountStatus: 'active',
    designation: 'Platform Administrator',
  });
});

after(async () => {
  try {
    await mongoose.connection.dropDatabase();
  } finally {
    await mongoose.disconnect();
    fs.rmSync(uploadDir, { recursive: true, force: true });
  }
});

test('health endpoint responds', async () => {
  const response = await request(app).get('/api/health').expect(200);
  assert.equal(response.body.status, 'ok');
  assert.equal(response.body.service, 'bizflow-server');
});

test('test suite is connected to an isolated test database', () => {
  assert.match(mongoose.connection.name, ISOLATED_TEST_DB_PATTERN);
  assert.notEqual(mongoose.connection.name.toLowerCase(), 'bizflow');
});

test('protected APIs reject unauthenticated requests', async () => {
  await request(app).get('/api/businesses').expect(401);
  await request(app).get('/api/applications').expect(401);
  await request(app).get('/api/admin/users').expect(401);
  await request(app).get('/api/officer/applications').expect(401);
});

test('public registration creates a business owner, accepts Gmail and short passwords, and rejects duplicates', async () => {
  state.businessAgent = request.agent(app);

  const response = await state.businessAgent
    .post('/api/auth/register')
    .send({
      name: 'Business Owner One',
      email: 'owner1@gmail.com',
      password: 'pw',
      phone: '+91 9876543210',
    })
    .expect(201);

  assert.equal(response.body.user.role, 'business');
  assert.equal(response.body.message, 'Registration successful! Please log in.');
  assert.ok(!JSON.stringify(response.body).includes('password'));
  assert.equal(
    (response.headers['set-cookie'] || []).some((cookie) => cookie.startsWith('bizflow_token=')),
    false,
  );

  const stored = await User.findOne({ email: 'owner1@gmail.com' }).select('+password');
  assert.ok(stored.password && stored.password !== 'pw');
  assert.match(stored.password, /^\$2[aby]\$/);

  // Registration must not create an authenticated session.
  await state.businessAgent.get('/api/auth/me').expect(401);

  const ownerLogin = await state.businessAgent
    .post('/api/auth/login')
    .send({ email: 'owner1@gmail.com', password: 'pw' })
    .expect(200);
  assert.equal(ownerLogin.body.user.role, 'business');

  const me = await state.businessAgent.get('/api/auth/me').expect(200);
  assert.equal(me.body.user.email, 'owner1@gmail.com');
  assert.equal(me.body.user.role, 'business');

  await request(app)
    .post('/api/auth/register')
    .send({ name: 'Duplicate', email: 'owner1@gmail.com', password: 'pw' })
    .expect(400);

  await request(app)
    .post('/api/auth/login')
    .send({ email: 'owner1@gmail.com', password: 'wrong-password' })
    .expect(401);

  await request(app)
    .post('/api/auth/login')
    .send({ email: 'owner1@gmail.com', password: 'pw' })
    .expect(200);

  await request(app)
    .post('/api/auth/register')
    .send({ name: 'Invalid Email', email: 'not-an-email', password: 'pw' })
    .expect(400);

  await request(app)
    .post('/api/auth/login')
    .send({ email: 'not-an-email', password: 'pw' })
    .expect(400);

  await state.businessAgent.get('/api/admin/users').expect(403);
});

test('public registration always creates business accounts and rejects privileged roles', async () => {
  await request(app)
    .post('/api/auth/register')
    .send({ name: 'Invalid Role', email: 'invalid.role@gmail.com', password: '1', role: 'superuser' })
    .expect(400);

  const officerAgent = request.agent(app);
  const officerAttempt = await officerAgent
    .post('/api/auth/register')
    .send({
      name: 'Registered Officer',
      email: 'registered.officer@gmail.com',
      password: '1',
      role: 'officer',
    })
    .expect(403);
  assert.match(officerAttempt.body.message, /limited to Business Owner/i);
  assert.equal(await User.exists({ email: 'registered.officer@gmail.com' }), null);
  await officerAgent.get('/api/auth/me').expect(401);

  const adminAgent = request.agent(app);
  const adminAttempt = await adminAgent
    .post('/api/auth/register')
    .send({
      name: 'Registered Admin',
      email: 'registered.admin@gmail.com',
      password: 'x',
      role: 'admin',
    })
    .expect(403);
  assert.match(adminAttempt.body.message, /limited to Business Owner/i);
  assert.equal(await User.exists({ email: 'registered.admin@gmail.com' }), null);
  await adminAgent.get('/api/auth/me').expect(401);

  // Privileged role attempts are rejected case-insensitively too.
  await request(app)
    .post('/api/auth/register')
    .send({
      name: 'Case Officer',
      email: 'case.officer@gmail.com',
      password: '1',
      role: 'OFFICER',
    })
    .expect(403);
  assert.equal(await User.exists({ email: 'case.officer@gmail.com' }), null);

  // A business role is accepted, stored as business, and password hashing still works.
  const businessAgent = request.agent(app);
  const businessRegistration = await businessAgent
    .post('/api/auth/register')
    .send({
      name: 'Registered Business',
      email: 'registered.business@gmail.com',
      password: '1',
      role: 'business',
    })
    .expect(201);
  assert.equal(businessRegistration.body.user.role, 'business');
  await businessAgent.get('/api/auth/me').expect(401);
  const storedBusiness = await User.findOne({ email: 'registered.business@gmail.com' }).select('+password');
  assert.ok(storedBusiness);
  assert.equal(storedBusiness.role, 'business');
  assert.ok(storedBusiness.password !== '1');
  assert.equal(await storedBusiness.comparePassword('1'), true);
  const businessLogin = await businessAgent
    .post('/api/auth/login')
    .send({ email: 'registered.business@gmail.com', password: '1' })
    .expect(200);
  assert.equal(businessLogin.body.user.role, 'business');
});

test('production public registration is limited to business accounts', async () => {
  const previousNodeEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  try {
    const adminAttempt = await request(app)
      .post('/api/auth/register')
      .send({
        name: 'Production Admin Attempt',
        email: 'prod.admin.attempt@gmail.com',
        password: 'pw',
        role: 'admin',
      })
      .expect(403);
    assert.match(adminAttempt.body.message, /limited to Business Owner/i);

    const officerAttempt = await request(app)
      .post('/api/auth/register')
      .send({
        name: 'Production Officer Attempt',
        email: 'prod.officer.attempt@gmail.com',
        password: 'pw',
        role: 'officer',
      })
      .expect(403);
    assert.match(officerAttempt.body.message, /limited to Business Owner/i);

    assert.equal(await User.exists({ email: 'prod.admin.attempt@gmail.com' }), null);
    assert.equal(await User.exists({ email: 'prod.officer.attempt@gmail.com' }), null);

    const businessResponse = await request(app)
      .post('/api/auth/register')
      .send({
        name: 'Production Business Owner',
        email: 'prod.business.owner@gmail.com',
        password: 'pw',
        role: 'business',
      })
      .expect(201);
    assert.equal(businessResponse.body.user.role, 'business');
  } finally {
    process.env.NODE_ENV = previousNodeEnv;
  }
});

test('admin login and admin management setup work', async () => {
  state.adminAgent = request.agent(app);
  const login = await state.adminAgent
    .post('/api/auth/login')
    .send({ email: 'admin@test.local', password: 'Admin@12345' })
    .expect(200);
  assert.equal(login.body.user.role, 'admin');

  const departmentResponse = await state.adminAgent
    .post('/api/admin/departments')
    .send({ name: 'Test Review Department', description: 'Integration test department' })
    .expect(201);
  state.department = departmentResponse.body.department;

  const approvalResponse = await state.adminAgent
    .post('/api/admin/approvals')
    .send({
      name: 'Test Trade Permit (Demo)',
      department: state.department.name,
      categories: ['Retail/Shops'],
      status: 'potential',
      shortDescription: 'Demo approval used by integration tests.',
      description: 'Test demo data only.',
      eligibility: 'Demo screening only.',
      requiredDocuments: ['Registration Certificate (demo)', 'Premises Address Proof (demo)'],
      isDemoData: true,
    })
    .expect(201);
  state.approval = approvalResponse.body.approval;

  const officerResponse = await state.adminAgent
    .post('/api/admin/users')
    .send({
      name: 'Review Officer One',
      email: 'officer1@test.local',
      password: 'Officer@12345',
      role: 'officer',
      department: state.department.id,
    })
    .expect(201);
  state.officer = officerResponse.body.user;
  assert.equal(state.officer.role, 'officer');
  assert.ok(!JSON.stringify(officerResponse.body).includes('password'));

  // Admin cannot create another admin through this endpoint.
  await state.adminAgent
    .post('/api/admin/users')
    .send({ name: 'Bad Admin', email: 'badadmin@test.local', password: 'Admin@12345', role: 'admin' })
    .expect(400);

  // Unauthenticated and non-admin users cannot create accounts through the admin API.
  await request(app)
    .post('/api/admin/users')
    .send({
      name: 'Unauthenticated User',
      email: 'unauth.user@test.local',
      password: 'User@12345',
      role: 'officer',
      department: state.department.id,
    })
    .expect(401);
  await state.businessAgent
    .post('/api/admin/users')
    .send({
      name: 'Business Created Officer',
      email: 'business.created.officer@test.local',
      password: 'User@12345',
      role: 'officer',
      department: state.department.id,
    })
    .expect(403);
  assert.equal(await User.exists({ email: 'unauth.user@test.local' }), null);
  assert.equal(await User.exists({ email: 'business.created.officer@test.local' }), null);
});

test('business creation, draft, uploads, submission and validation', async () => {
  const badBusiness = await state.businessAgent
    .post('/api/businesses')
    .send({ businessName: 'Invalid Business', category: 'Retail/Shops', businessType: 'Partnership', state: 'Maharashtra', district: 'Pune', city: 'Pune', pincode: '12', fullAddress: 'Somewhere', registrationNumber: 'REG-INVALID' })
    .expect(400);
  assert.match(badBusiness.body.message, /pincode/i);

  const businessResponse = await state.businessAgent
    .post('/api/businesses')
    .send({
      businessName: 'Test Retail Store',
      category: 'Retail/Shops',
      businessType: 'Partnership',
      description: 'Integration test business.',
      state: 'Maharashtra',
      district: 'Pune',
      city: 'Pune',
      pincode: '411001',
      fullAddress: '101 Test Street, Pune, Maharashtra 411001',
      registrationNumber: 'TEST-REG-0001',
    })
    .expect(201);
  state.business = businessResponse.body.business;

  const approvals = await state.businessAgent.get('/api/approvals').expect(200);
  assert.ok(approvals.body.approvals.some((approval) => approval.id === state.approval.id));

  const draftResponse = await state.businessAgent
    .post('/api/applications')
    .send({
      businessId: state.business.id,
      approvalId: state.approval.id,
      applicant: {
        fullName: 'Business Owner One',
        email: 'owner1@test.local',
        phone: '+91 9876543210',
        designation: 'Owner',
        idType: 'PAN (demo)',
        idNumber: 'ABCDE1234F',
        correspondenceAddress: '101 Test Street, Pune 411001',
      },
      formValues: {
        applicationPurpose: 'New approval / registration',
        outletType: 'Single shop',
        operationalNotes: 'Test operational notes for the demo application flow.',
        declarationAccepted: true,
      },
    })
    .expect(201);
  state.application = draftResponse.body.application;
  assert.equal(state.application.status, 'draft');
  state.applicationId = state.application.applicationId;

  // Required document validation blocks premature submission.
  const premature = await state.businessAgent
    .post(`/api/applications/${state.applicationId}/submit`)
    .expect(400);
  assert.match(premature.body.message, /required documents/i);

  // Unsupported file type is rejected.
  const badUpload = await state.businessAgent
    .post(`/api/applications/${state.applicationId}/documents`)
    .field('slotId', 'req-0')
    .field('slotLabel', state.approval.requiredDocuments[0])
    .attach('files', Buffer.from('not allowed'), { filename: 'bad.txt', contentType: 'text/plain' })
    .expect(400);
  assert.match(badUpload.body.message, /Unsupported file type/i);

  const uploadOne = await state.businessAgent
    .post(`/api/applications/${state.applicationId}/documents`)
    .field('slotId', 'req-0')
    .field('slotLabel', state.approval.requiredDocuments[0])
    .field('documentType', 'Business Registration')
    .attach('files', PDF_BUFFER, { filename: 'registration.pdf', contentType: 'application/pdf' })
    .expect(201);
  state.documents = uploadOne.body.documents;

  const uploadTwo = await state.businessAgent
    .post(`/api/applications/${state.applicationId}/documents`)
    .field('slotId', 'req-1')
    .field('slotLabel', state.approval.requiredDocuments[1])
    .field('documentType', 'Address Proof')
    .attach('files', PNG_BUFFER, { filename: 'address.png', contentType: 'image/png' })
    .expect(201);
  state.documents = [...state.documents, ...uploadTwo.body.documents];
  assert.equal(state.documents.length, 2);

  const submitted = await state.businessAgent
    .post(`/api/applications/${state.applicationId}/submit`)
    .expect(200);
  assert.equal(submitted.body.application.status, 'submitted');
  state.application = submitted.body.application;
});

test('document downloads are protected and uploads folder is not public', async () => {
  const docId = state.documents[0].id;
  const download = await state.businessAgent
    .get(`/api/documents/${docId}/download`)
    .expect(200);
  assert.match(download.headers['content-type'], /application\/pdf/);

  // Another business owner cannot access the document.
  state.otherBusinessAgent = request.agent(app);
  await state.otherBusinessAgent
    .post('/api/auth/register')
    .send({ name: 'Other Owner', email: 'owner2@test.local', password: 'Business@12345' })
    .expect(201);
  await state.otherBusinessAgent
    .post('/api/auth/login')
    .send({ email: 'owner2@test.local', password: 'Business@12345' })
    .expect(200);
  await state.otherBusinessAgent.get(`/api/documents/${docId}/download`).expect(403);
  await state.otherBusinessAgent.get(`/api/applications/${state.applicationId}`).expect(403);

  // Uploads folder is not served publicly.
  const filename = state.documents[0].storedFileName;
  await request(app).get(`/uploads/${filename}`).expect(404);
  await request(app).get(`/api/uploads/${filename}`).expect(404);
});

test('admin sees submitted application, assigns officer, audit logs recorded', async () => {
  const list = await state.adminAgent.get('/api/admin/applications').expect(200);
  const application = list.body.applications.find((item) => item.applicationId === state.applicationId);
  assert.ok(application);
  assert.equal(application.status, 'submitted');

  const assign = await state.adminAgent
    .patch(`/api/admin/applications/${state.applicationId}/assign`)
    .send({ officerId: state.officer.id })
    .expect(200);
  assert.equal(assign.body.application.assignedOfficerId, state.officer.id);
  state.application = assign.body.application;

  const audit = await state.adminAgent.get('/api/admin/audit-logs').expect(200);
  assert.ok(audit.body.logs.some((log) => log.action === 'Application assigned'));
});

test('officer review workflow: under review, corrections, private note, document verification', async () => {
  state.officerAgent = request.agent(app);
  const login = await state.officerAgent
    .post('/api/auth/login')
    .send({ email: 'officer1@test.local', password: 'Officer@12345' })
    .expect(200);
  assert.equal(login.body.user.role, 'officer');

  // Officer cannot access admin APIs.
  await state.officerAgent.get('/api/admin/users').expect(403);
  await state.officerAgent
    .post('/api/admin/users')
    .send({
      name: 'Officer Created Officer',
      email: 'officer.created.officer@test.local',
      password: 'User@12345',
      role: 'officer',
      department: state.department.id,
    })
    .expect(403);
  assert.equal(await User.exists({ email: 'officer.created.officer@test.local' }), null);

  const assigned = await state.officerAgent.get('/api/officer/applications').expect(200);
  assert.ok(assigned.body.applications.some((item) => item.applicationId === state.applicationId));

  const underReview = await state.officerAgent
    .patch(`/api/officer/applications/${state.applicationId}/status`)
    .send({ status: 'Under Review', reason: 'Review started.' })
    .expect(200);
  assert.equal(underReview.body.application.status, 'under-review');

  // Invalid status transition is rejected.
  await state.officerAgent
    .patch(`/api/officer/applications/${state.applicationId}/status`)
    .send({ status: 'under-review' })
    .expect(400);

  // Correction Required requires a reason.
  await state.officerAgent
    .patch(`/api/officer/applications/${state.applicationId}/status`)
    .send({ status: 'Correction Required' })
    .expect(400);

  const corrections = await state.officerAgent
    .patch(`/api/officer/applications/${state.applicationId}/status`)
    .send({
      status: 'Correction Required',
      reason: 'Please upload a clearer address proof.',
      internalNote: 'Owner address proof appears blurry.',
    })
    .expect(200);
  assert.equal(corrections.body.application.status, 'action-required');
  assert.ok(corrections.body.application.correctionRequests.some((request) => request.status === 'open'));
  assert.ok(corrections.body.application.officerNotes.some((note) => note.text.includes('blurry')));

  const noteResponse = await state.officerAgent
    .post(`/api/officer/applications/${state.applicationId}/notes`)
    .send({ text: 'PRIVATE_NOTE_SHOULD_NOT_LEAK' })
    .expect(201);
  state.privateNoteApp = noteResponse.body.application;

  // Business owner must never see internal notes or private activity.
  const businessView = await state.businessAgent
    .get(`/api/applications/${state.applicationId}`)
    .expect(200);
  assert.equal('officerNotes' in businessView.body.application, false);
  assert.equal('officerActivity' in businessView.body.application, false);
  assert.ok(!JSON.stringify(businessView.body).includes('PRIVATE_NOTE_SHOULD_NOT_LEAK'));
  assert.ok(businessView.body.application.correctionRequests.some((request) => request.status === 'open'));

  // Document verification.
  const verify = await state.officerAgent
    .patch(`/api/documents/${state.documents[1].id}/verify`)
    .send({ status: 'requires_correction', officerRemarks: 'Upload a clearer copy.' })
    .expect(200);
  assert.equal(verify.body.document.verificationStatus, 'requires_correction');
  assert.equal(verify.body.document.reviewRemark, 'Upload a clearer copy.');
  assert.equal(verify.body.application.status, 'action-required');
});

test('business owner replaces corrected document, resubmits and receives notifications', async () => {
  const replace = await state.businessAgent
    .put(`/api/documents/${state.documents[1].id}/replace`)
    .attach('file', PNG_BUFFER, { filename: 'address-corrected.png', contentType: 'image/png' })
    .field('note', 'Corrected address proof')
    .expect(200);
  assert.equal(replace.body.document.verificationStatus, 'pending');
  assert.equal(replace.body.document.name, 'address-corrected.png');
  assert.ok(replace.body.document.versions.length >= 2);

  const beforeResubmit = await state.businessAgent
    .get(`/api/applications/${state.applicationId}`)
    .expect(200);
  assert.equal(beforeResubmit.body.application.status, 'action-required');

  const resubmitted = await state.businessAgent
    .post(`/api/applications/${state.applicationId}/submit`)
    .expect(200);
  assert.equal(resubmitted.body.application.status, 'submitted');
  assert.ok(resubmitted.body.application.statusHistory.length >= 4);

  const notifications = await state.businessAgent.get('/api/notifications').expect(200);
  assert.ok(notifications.body.notifications.some((item) => item.title.includes('Correction') || item.title.includes('Document')));
  assert.ok(notifications.body.unreadCount > 0);

  const firstUnread = notifications.body.notifications.find((item) => !item.isRead);
  const markOne = await state.businessAgent
    .patch(`/api/notifications/${firstUnread.id}/read`)
    .expect(200);
  assert.equal(markOne.body.notification.isRead, true);

  await state.businessAgent.patch('/api/notifications/read-all').expect(200);
  const afterRead = await state.businessAgent.get('/api/notifications').expect(200);
  assert.equal(afterRead.body.unreadCount, 0);
});

test('officer approves; compliance record is created; transitions locked', async () => {
  const approved = await state.officerAgent
    .patch(`/api/officer/applications/${state.applicationId}/status`)
    .send({ status: 'Approved', reason: 'All documents verified.' })
    .expect(200);
  assert.equal(approved.body.application.status, 'approved');
  assert.ok(approved.body.application.complianceRecordId);
  state.complianceRecordId = approved.body.application.complianceRecordId;

  // Finalised application cannot change status again.
  await state.officerAgent
    .patch(`/api/officer/applications/${state.applicationId}/status`)
    .send({ status: 'rejected', reason: 'Too late' })
    .expect(400);

  const compliance = await state.businessAgent.get('/api/compliance').expect(200);
  const record = compliance.body.complianceRecords.find((item) => item.id === approved.body.application.complianceRecordId);
  assert.ok(record);
  assert.equal(record.approvalId, state.approval.id);
});

test('business owner submits renewal linked to the compliance record', async () => {
  const compliance = await state.businessAgent.get('/api/compliance').expect(200);
  const record = compliance.body.complianceRecords[0];

  const renewalDraft = await state.businessAgent
    .post('/api/applications')
    .send({
      businessId: state.business.id,
      approvalId: state.approval.id,
      complianceRecordId: record.id,
      applicant: {
        fullName: 'Business Owner One',
        email: 'owner1@test.local',
        phone: '+91 9876543210',
        designation: 'Owner',
        idType: 'PAN (demo)',
        idNumber: 'ABCDE1234F',
        correspondenceAddress: '101 Test Street, Pune 411001',
      },
      formValues: { applicationPurpose: 'Renewal / continuation (demo)', outletType: 'Single shop', operationalNotes: 'Renewal application for test.' },
    })
    .expect(201);
  assert.equal(renewalDraft.body.application.complianceRecordId, record.id);

  // Draft can be deleted by its owner.
  await state.businessAgent
    .delete(`/api/applications/${renewalDraft.body.application.applicationId}`)
    .expect(200);
  await state.businessAgent
    .get(`/api/applications/${renewalDraft.body.application.applicationId}`)
    .expect(404);
});

test('approved renewal extends the linked compliance record once and updates renewal history', async () => {
  const beforeRecords = await state.businessAgent.get('/api/compliance').expect(200);
  const originalRecord = beforeRecords.body.complianceRecords.find((item) => item.id === state.complianceRecordId);
  assert.ok(originalRecord, 'initial approval should create the compliance record');
  const matchingBefore = beforeRecords.body.complianceRecords.filter((item) => (
    item.businessId === state.business.id && item.approvalId === state.approval.id
  ));
  assert.equal(matchingBefore.length, 1, 'initial approval should create exactly one compliance record');

  const originalIssueDate = originalRecord.issueDate;
  const originalExpiryDate = originalRecord.expiryDate;
  const expectedExpiryDate = addYearToDateOnly(originalExpiryDate);

  const renewalDraft = await state.businessAgent
    .post('/api/applications')
    .send({
      businessId: state.business.id,
      approvalId: state.approval.id,
      complianceRecordId: state.complianceRecordId,
      applicant: {
        fullName: 'Business Owner One',
        email: 'owner1@test.local',
        phone: '+91 9876543210',
        designation: 'Owner',
        idType: 'PAN (demo)',
        idNumber: 'ABCDE1234F',
        correspondenceAddress: '101 Test Street, Pune 411001',
      },
      formValues: { applicationPurpose: 'Renewal / continuation (demo)', outletType: 'Single shop', operationalNotes: 'Renewal application for expiry update test.' },
    })
    .expect(201);
  const renewalMongoId = renewalDraft.body.application.applicationId;
  const renewalNumber = renewalDraft.body.application.applicationNumber;
  assert.equal(renewalDraft.body.application.complianceRecordId, state.complianceRecordId);

  await state.businessAgent
    .post(`/api/applications/${renewalMongoId}/documents`)
    .field('slotId', 'req-0')
    .field('slotLabel', state.approval.requiredDocuments[0])
    .field('documentType', 'Business Registration')
    .attach('files', PDF_BUFFER, { filename: 'renewal-registration.pdf', contentType: 'application/pdf' })
    .expect(201);
  await state.businessAgent
    .post(`/api/applications/${renewalMongoId}/documents`)
    .field('slotId', 'req-1')
    .field('slotLabel', state.approval.requiredDocuments[1])
    .field('documentType', 'Address Proof')
    .attach('files', PNG_BUFFER, { filename: 'renewal-address.png', contentType: 'image/png' })
    .expect(201);
  await state.businessAgent
    .post(`/api/applications/${renewalMongoId}/submit`)
    .expect(200);
  await state.adminAgent
    .patch(`/api/admin/applications/${renewalMongoId}/assign`)
    .send({ officerId: state.officer.id })
    .expect(200);

  const approved = await state.officerAgent
    .patch(`/api/officer/applications/${renewalMongoId}/status`)
    .send({ status: 'Approved', reason: 'Renewal verified.' })
    .expect(200);
  assert.equal(approved.body.application.status, 'approved');
  assert.equal(approved.body.application.complianceRecordId, state.complianceRecordId);

  const afterRecords = await state.businessAgent.get('/api/compliance').expect(200);
  const updatedRecord = afterRecords.body.complianceRecords.find((item) => item.id === state.complianceRecordId);
  assert.ok(updatedRecord);
  const matchingAfter = afterRecords.body.complianceRecords.filter((item) => (
    item.businessId === state.business.id && item.approvalId === state.approval.id
  ));
  assert.equal(matchingAfter.length, 1, 'renewal approval must not create a duplicate compliance record');
  assert.equal(updatedRecord.id, state.complianceRecordId);
  assert.equal(updatedRecord.issueDate, originalIssueDate);
  assert.equal(updatedRecord.expiryDate, expectedExpiryDate);
  assert.notEqual(updatedRecord.expiryDate, originalExpiryDate);

  assert.equal(updatedRecord.history.length, originalRecord.history.length + 1);
  assert.equal(updatedRecord.history[0].title, originalRecord.history[0].title);
  const renewalEntry = updatedRecord.history.find((entry) => entry.applicationId === renewalMongoId);
  assert.ok(renewalEntry, 'renewal history entry missing');
  assert.equal(renewalEntry.applicationNumber, renewalNumber);
  assert.equal(renewalEntry.previousExpiryDate, originalExpiryDate);
  assert.equal(renewalEntry.newExpiryDate, expectedExpiryDate);
  assert.match(renewalEntry.date, /^\d{4}-\d{2}-\d{2}$/);
  assert.match(renewalEntry.note, new RegExp(renewalNumber));
  assert.match(renewalEntry.note, new RegExp(originalExpiryDate));
  assert.match(renewalEntry.note, new RegExp(expectedExpiryDate));

  // A repeated approval request must not extend the expiry a second time.
  await state.officerAgent
    .patch(`/api/officer/applications/${renewalMongoId}/status`)
    .send({ status: 'Approved', reason: 'Duplicate approval attempt.' })
    .expect(400);

  const afterRepeat = await state.businessAgent.get('/api/compliance').expect(200);
  const recordAfterRepeat = afterRepeat.body.complianceRecords.find((item) => item.id === state.complianceRecordId);
  assert.equal(recordAfterRepeat.expiryDate, expectedExpiryDate);
  assert.equal(recordAfterRepeat.history.filter((entry) => entry.applicationId === renewalMongoId).length, 1);

  // Re-running the approval service for the same application is also idempotent.
  const rawRenewal = await Application.findById(renewalMongoId);
  await createComplianceForApprovedApplication(rawRenewal, state.officer);
  const afterHelperRetry = await state.businessAgent.get('/api/compliance').expect(200);
  const recordAfterHelperRetry = afterHelperRetry.body.complianceRecords.find((item) => item.id === state.complianceRecordId);
  assert.equal(recordAfterHelperRetry.expiryDate, expectedExpiryDate);
  assert.equal(recordAfterHelperRetry.history.filter((entry) => entry.applicationId === renewalMongoId).length, 1);
});

test('rejected or correction-required renewal applications do not extend the compliance expiry date', async () => {
  const baseline = await state.businessAgent.get('/api/compliance').expect(200);
  const beforeRecord = baseline.body.complianceRecords.find((item) => item.id === state.complianceRecordId);
  const expiryBefore = beforeRecord.expiryDate;
  const historyBefore = beforeRecord.history.length;

  const renewalDraft = await state.businessAgent
    .post('/api/applications')
    .send({
      businessId: state.business.id,
      approvalId: state.approval.id,
      complianceRecordId: state.complianceRecordId,
      applicant: {
        fullName: 'Business Owner One',
        email: 'owner1@test.local',
        phone: '+91 9876543210',
        designation: 'Owner',
        idType: 'PAN (demo)',
        idNumber: 'ABCDE1234F',
        correspondenceAddress: '101 Test Street, Pune 411001',
      },
      formValues: { applicationPurpose: 'Renewal / continuation (demo)', outletType: 'Single shop', operationalNotes: 'Renewal application for rejection test.' },
    })
    .expect(201);
  const renewalMongoId = renewalDraft.body.application.applicationId;

  await state.businessAgent
    .post(`/api/applications/${renewalMongoId}/documents`)
    .field('slotId', 'req-0')
    .field('slotLabel', state.approval.requiredDocuments[0])
    .field('documentType', 'Business Registration')
    .attach('files', PDF_BUFFER, { filename: 'renewal-reject-registration.pdf', contentType: 'application/pdf' })
    .expect(201);
  await state.businessAgent
    .post(`/api/applications/${renewalMongoId}/documents`)
    .field('slotId', 'req-1')
    .field('slotLabel', state.approval.requiredDocuments[1])
    .field('documentType', 'Address Proof')
    .attach('files', PNG_BUFFER, { filename: 'renewal-reject-address.png', contentType: 'image/png' })
    .expect(201);
  await state.businessAgent
    .post(`/api/applications/${renewalMongoId}/submit`)
    .expect(200);
  await state.adminAgent
    .patch(`/api/admin/applications/${renewalMongoId}/assign`)
    .send({ officerId: state.officer.id })
    .expect(200);

  const corrections = await state.officerAgent
    .patch(`/api/officer/applications/${renewalMongoId}/status`)
    .send({ status: 'Correction Required', reason: 'Renewal documents are unclear.' })
    .expect(200);
  assert.equal(corrections.body.application.status, 'action-required');

  const afterCorrection = await state.businessAgent.get('/api/compliance').expect(200);
  const recordAfterCorrection = afterCorrection.body.complianceRecords.find((item) => item.id === state.complianceRecordId);
  assert.equal(recordAfterCorrection.expiryDate, expiryBefore);
  assert.equal(recordAfterCorrection.history.length, historyBefore);

  const rejected = await state.officerAgent
    .patch(`/api/officer/applications/${renewalMongoId}/status`)
    .send({ status: 'Rejected', reason: 'Renewal not acceptable in current form.' })
    .expect(200);
  assert.equal(rejected.body.application.status, 'rejected');

  const afterRejection = await state.businessAgent.get('/api/compliance').expect(200);
  const recordAfterRejection = afterRejection.body.complianceRecords.find((item) => item.id === state.complianceRecordId);
  assert.equal(recordAfterRejection.expiryDate, expiryBefore);
  assert.equal(recordAfterRejection.history.length, historyBefore);
});

test('admin confirms same application is approved; dashboards, audit logs and reports reflect state', async () => {
  const detail = await state.adminAgent
    .get(`/api/admin/applications/${state.applicationId}`)
    .expect(200);
  assert.equal(detail.body.application.status, 'approved');
  assert.equal(detail.body.application.applicationNumber, state.application.applicationNumber);

  const dashboard = await state.adminAgent.get('/api/admin/dashboard').expect(200);
  assert.ok(dashboard.body.stats.approved >= 1);

  const reports = await state.adminAgent.get('/api/admin/reports').expect(200);
  assert.ok(reports.body.summary.totalApplications >= 1);
  assert.ok(reports.body.statusCounts.Approved >= 1);

  const audit = await state.adminAgent.get('/api/admin/audit-logs').expect(200);
  const actions = audit.body.logs.map((log) => log.action);
  assert.ok(actions.includes('Application submitted'));
  assert.ok(actions.includes('Application assigned'));
  assert.ok(actions.includes('Application approved'));
  assert.ok(actions.some((action) => action.includes('Document marked')));

  const officerNotifications = await state.officerAgent.get('/api/notifications').expect(200);
  assert.ok(officerNotifications.body.notifications.some((item) => item.title === 'New application assigned'));

  const businessNotifications = await state.businessAgent.get('/api/notifications').expect(200);
  assert.ok(businessNotifications.body.notifications.some((item) => item.title === 'Application approved'));
});

test('admin department, catalogue, categories, workflows, announcements and settings management', async () => {
  const categories = await state.adminAgent.get('/api/admin/categories').expect(200);
  const newCategory = 'Test Category';
  const added = await state.adminAgent.post('/api/admin/categories').send({ name: newCategory }).expect(201);
  assert.ok(added.body.categories.includes(newCategory));
  await state.adminAgent.delete(`/api/admin/categories/${encodeURIComponent(newCategory)}`).expect(200);
  assert.ok(categories.body.categories.length > 0);

  const workflow = await state.adminAgent
    .post('/api/admin/workflows')
    .send({
      name: 'Test Workflow',
      category: 'All categories',
      active: true,
      stages: [{ name: 'Review', department: state.department.name }],
    })
    .expect(201);
  await state.adminAgent
    .put(`/api/admin/workflows/${workflow.body.workflow.id}`)
    .send({ name: 'Test Workflow Updated', category: 'All categories', active: false, stages: [{ name: 'Final review', department: state.department.name }] })
    .expect(200);
  await state.adminAgent.delete(`/api/admin/workflows/${workflow.body.workflow.id}`).expect(200);

  const announcement = await state.adminAgent
    .post('/api/admin/notifications')
    .send({ title: 'Test announcement', message: 'Demo announcement for tests.', audience: 'Business Owners', active: true })
    .expect(201);
  const businessNotifs = await state.businessAgent.get('/api/notifications').expect(200);
  assert.ok(businessNotifs.body.notifications.some((item) => item.title === 'Test announcement'));
  await state.adminAgent
    .delete(`/api/admin/notifications/${announcement.body.notification.id}`)
    .expect(200);

  const settings = await state.adminAgent
    .put('/api/admin/settings')
    .send({ compactTables: true, weeklySummary: false, timezone: 'Asia/Kolkata' })
    .expect(200);
  assert.equal(settings.body.settings.compactTables, true);

  // Approval deletion: linked approval is deactivated, not destroyed.
  const deactivate = await state.adminAgent
    .delete(`/api/admin/approvals/${state.approval.id}`)
    .expect(200);
  assert.equal(deactivate.body.deactivated, true);
  const approvalsList = await state.adminAgent.get('/api/admin/approvals').expect(200);
  const deactivated = approvalsList.body.approvals.find((item) => item.id === state.approval.id);
  assert.equal(deactivated.status, 'inactive');
});

test('admin account deactivation blocks access; logout clears session', async () => {
  await state.adminAgent
    .patch(`/api/admin/users/${state.officer.id}/status`)
    .send({ status: 'inactive' })
    .expect(200);
  await state.officerAgent.get('/api/officer/applications').expect(403);
  await state.adminAgent
    .patch(`/api/admin/users/${state.officer.id}/status`)
    .send({ status: 'active' })
    .expect(200);
  await state.officerAgent.get('/api/officer/applications').expect(200);

  await state.businessAgent.post('/api/auth/logout').expect(200);
  await state.businessAgent.get('/api/auth/me').expect(401);
});

test('profile update, password change, business CRUD and draft editing persist', async () => {
  const ownerAgent = request.agent(app);
  await ownerAgent
    .post('/api/auth/register')
    .send({ name: 'Profile Owner', email: 'owner3@test.local', password: 'Business@12345' })
    .expect(201);
  await ownerAgent
    .post('/api/auth/login')
    .send({ email: 'owner3@test.local', password: 'Business@12345' })
    .expect(200);

  const profile = await ownerAgent
    .put('/api/auth/profile')
    .send({ name: 'Profile Owner Updated', phone: '+91 9000000001', designation: 'Founder' })
    .expect(200);
  assert.equal(profile.body.user.name, 'Profile Owner Updated');
  assert.equal(profile.body.user.phone, '+91 9000000001');
  assert.ok(!JSON.stringify(profile.body).includes('password'));

  await ownerAgent
    .put('/api/auth/password')
    .send({ currentPassword: 'Business@12345', newPassword: 'Business@67890' })
    .expect(200);
  await ownerAgent.post('/api/auth/logout').expect(200);
  await request(app)
    .post('/api/auth/login')
    .send({ email: 'owner3@test.local', password: 'Business@12345' })
    .expect(401);
  await ownerAgent
    .post('/api/auth/login')
    .send({ email: 'owner3@test.local', password: 'Business@67890' })
    .expect(200);

  const createdBusiness = await ownerAgent
    .post('/api/businesses')
    .send({
      businessName: 'Owner Three Supplies',
      category: 'Retail/Shops',
      businessType: 'Partnership',
      description: 'Initial description.',
      state: 'Maharashtra',
      district: 'Pune',
      city: 'Pune',
      pincode: '411002',
      fullAddress: '202 Sample Road, Pune, Maharashtra 411002',
      registrationNumber: 'TEST-REG-0003',
    })
    .expect(201);
  const businessId = createdBusiness.body.business.id;

  const updatedBusiness = await ownerAgent
    .put(`/api/businesses/${businessId}`)
    .send({ businessName: 'Owner Three Supplies Updated', description: 'Updated description.' })
    .expect(200);
  assert.equal(updatedBusiness.body.business.businessName, 'Owner Three Supplies Updated');
  assert.equal(updatedBusiness.body.business.description, 'Updated description.');
  assert.equal(updatedBusiness.body.business.pincode, '411002');

  await state.otherBusinessAgent.get(`/api/businesses/${businessId}`).expect(403);
  await state.otherBusinessAgent.put(`/api/businesses/${businessId}`).send({ businessName: 'Hijack' }).expect(403);

  const approvalResponse = await state.adminAgent
    .post('/api/admin/approvals')
    .send({
      name: 'Second Demo Approval',
      department: state.department.name,
      categories: ['Retail/Shops'],
      status: 'potential',
      shortDescription: 'Second demo approval.',
      description: 'Demo only.',
      eligibility: 'Demo only.',
      requiredDocuments: ['Demo Doc A'],
      isDemoData: true,
    })
    .expect(201);
  const secondApproval = approvalResponse.body.approval;

  const draft = await ownerAgent
    .post('/api/applications')
    .send({
      businessId,
      approvalId: secondApproval.id,
      applicant: {
        fullName: 'Profile Owner Updated',
        email: 'owner3@test.local',
        phone: '+91 9000000001',
        designation: 'Founder',
        idType: 'PAN (demo)',
        idNumber: 'ABCDE1234F',
        correspondenceAddress: '202 Sample Road, Pune 411002',
      },
      formValues: { applicationPurpose: 'New approval / registration', outletType: 'Single shop', operationalNotes: 'Initial notes.' },
    })
    .expect(201);
  const draftId = draft.body.application.applicationId;

  // Editing a draft must persist the changed applicant and form values.
  const edited = await ownerAgent
    .put(`/api/applications/${draftId}`)
    .send({
      businessId,
      approvalId: secondApproval.id,
      applicant: {
        fullName: 'Profile Owner Updated',
        email: 'owner3@test.local',
        phone: '+91 9000000001',
        designation: 'Managing Partner',
        idType: 'PAN (demo)',
        idNumber: 'ABCDE1234F',
        correspondenceAddress: '202 Sample Road, Pune 411002',
      },
      formValues: { applicationPurpose: 'New approval / registration', outletType: 'Single shop', operationalNotes: 'Updated operational notes with enough detail.' },
    })
    .expect(200);
  assert.equal(edited.body.application.applicantDesignation, 'Managing Partner');
  assert.equal(edited.body.application.formValues.operationalNotes, 'Updated operational notes with enough detail.');

  await ownerAgent
    .post(`/api/applications/${draftId}/documents`)
    .field('slotId', 'req-second-0')
    .field('slotLabel', 'Demo Doc A')
    .field('documentType', 'Supporting Document')
    .attach('files', PDF_BUFFER, { filename: 'demo-doc-a.pdf', contentType: 'application/pdf' })
    .expect(201);

  const submitted = await ownerAgent.post(`/api/applications/${draftId}/submit`).expect(200);
  assert.equal(submitted.body.application.status, 'submitted');

  state.secondBusinessId = businessId;
  state.secondApplicationId = submitted.body.application.applicationId;
  state.secondApprovalId = secondApproval.id;
  state.ownerThreeAgent = ownerAgent;
});

test('officers only access their assigned records including compliance documents', async () => {
  const officerTwoResponse = await state.adminAgent
    .post('/api/admin/users')
    .send({
      name: 'Review Officer Two',
      email: 'officer2@test.local',
      password: 'Officer@12345',
      role: 'officer',
      department: state.department.id,
    })
    .expect(201);
  state.officerTwo = officerTwoResponse.body.user;

  const officerTwoAgent = request.agent(app);
  await officerTwoAgent
    .post('/api/auth/login')
    .send({ email: 'officer2@test.local', password: 'Officer@12345' })
    .expect(200);

  const assignedList = await officerTwoAgent.get('/api/officer/applications').expect(200);
  assert.equal(assignedList.body.applications.length, 0);
  await officerTwoAgent.get(`/api/officer/applications/${state.applicationId}`).expect(403);
  await officerTwoAgent.get(`/api/applications/${state.applicationId}`).expect(403);
  await officerTwoAgent.get(`/api/documents/${state.documents[0].id}/download`).expect(403);
  await officerTwoAgent.get(`/api/compliance/${state.complianceRecordId}`).expect(403);
  const businesses = await officerTwoAgent.get('/api/businesses').expect(200);
  assert.equal(businesses.body.businesses.length, 0);

  // The assigned officer retains access to the compliance record.
  const assignedCompliance = await state.officerAgent
    .get(`/api/compliance/${state.complianceRecordId}`)
    .expect(200);
  assert.equal(assignedCompliance.body.complianceRecord.id, state.complianceRecordId);

  // An admin can still assign the second application to officer two.
  const assigned = await state.adminAgent
    .patch(`/api/admin/applications/${state.secondApplicationId}/assign`)
    .send({ officerId: state.officerTwo.id })
    .expect(200);
  assert.equal(assigned.body.application.assignedOfficerId, state.officerTwo.id);

  const officerTwoList = await officerTwoAgent.get('/api/officer/applications').expect(200);
  assert.ok(officerTwoList.body.applications.some((item) => item.applicationId === state.secondApplicationId));

  // Officer profile updates persist to the database.
  const officerProfile = await officerTwoAgent
    .put('/api/auth/profile')
    .send({ name: 'Review Officer Two Updated', phone: '+91 9000000002', designation: 'Senior Officer', department: state.department.name })
    .expect(200);
  assert.equal(officerProfile.body.user.name, 'Review Officer Two Updated');
  assert.equal(officerProfile.body.user.department, state.department.name);

  // Officer two cannot modify officer one's records or other applications.
  await officerTwoAgent
    .patch(`/api/officer/applications/${state.applicationId}/status`)
    .send({ status: 'Under Review' })
    .expect(403);
});

test('direct document URLs enforce ownership for business owners, officers and admins', async () => {
  const docId = state.documents[0].id;
  const filename = state.documents[0].storedFileName;
  const assertJsonDenied = (response, expectedStatus) => {
    assert.equal(response.status, expectedStatus);
    assert.match(response.headers['content-type'] || '', /application\/json/);
    assert.ok(!Buffer.isBuffer(response.body));
    assert.ok(!JSON.stringify(response.body).includes('%PDF-'));
  };
  const assertPdf = (response) => {
    assert.match(response.headers['content-type'] || '', /application\/pdf/);
    assert.ok(Buffer.isBuffer(response.body) && response.body.length > 0);
    assert.equal(response.body.subarray(0, 5).toString('ascii'), '%PDF-');
  };

  // Unauthenticated direct access is rejected and never returns file contents.
  const unauthMetadata = await request(app).get(`/api/documents/${docId}`).expect(401);
  assertJsonDenied(unauthMetadata, 401);
  const unauthDownload = await request(app).get(`/api/documents/${docId}/download`).expect(401);
  assertJsonDenied(unauthDownload, 401);

  // The owning Business Owner can access metadata and the PDF.
  const owningOwnerAgent = request.agent(app);
  await owningOwnerAgent
    .post('/api/auth/login')
    .send({ email: 'owner1@gmail.com', password: 'pw' })
    .expect(200);
  const ownerMetadata = await owningOwnerAgent.get(`/api/documents/${docId}`).expect(200);
  assert.equal(ownerMetadata.body.document.id, docId);
  const ownerDownload = await owningOwnerAgent.get(`/api/documents/${docId}/download`).expect(200);
  assertPdf(ownerDownload);

  // A different Business Owner cannot access metadata, download or the list entry.
  const otherMetadata = await state.otherBusinessAgent.get(`/api/documents/${docId}`).expect(403);
  assertJsonDenied(otherMetadata, 403);
  assert.match(otherMetadata.body.message, /do not have access/i);
  const otherDownload = await state.otherBusinessAgent.get(`/api/documents/${docId}/download`).expect(403);
  assertJsonDenied(otherDownload, 403);
  const otherList = await state.otherBusinessAgent.get('/api/documents').expect(200);
  assert.ok(!otherList.body.documents.some((doc) => doc.id === docId));

  // An unassigned Officer cannot access the document directly.
  const unassignedOfficer = request.agent(app);
  await unassignedOfficer
    .post('/api/auth/login')
    .send({ email: 'officer2@test.local', password: 'Officer@12345' })
    .expect(200);
  const unassignedMetadata = await unassignedOfficer.get(`/api/documents/${docId}`).expect(403);
  assertJsonDenied(unassignedMetadata, 403);
  const unassignedDownload = await unassignedOfficer.get(`/api/documents/${docId}/download`).expect(403);
  assertJsonDenied(unassignedDownload, 403);

  // The assigned Officer and an authenticated Admin retain access.
  await state.officerAgent.get(`/api/documents/${docId}`).expect(200);
  const assignedOfficerDownload = await state.officerAgent.get(`/api/documents/${docId}/download`).expect(200);
  assertPdf(assignedOfficerDownload);
  const adminMetadata = await state.adminAgent.get(`/api/documents/${docId}`).expect(200);
  assert.equal(adminMetadata.body.document.id, docId);
  const adminDownload = await state.adminAgent.get(`/api/documents/${docId}/download`).expect(200);
  assertPdf(adminDownload);

  // Direct static upload URLs are never served, authenticated or not.
  for (const agent of [request(app), owningOwnerAgent, state.otherBusinessAgent, state.adminAgent]) {
    const staticRoot = await agent.get(`/uploads/${filename}`).expect(404);
    assertJsonDenied(staticRoot, 404);
    const staticApi = await agent.get(`/api/uploads/${filename}`).expect(404);
    assertJsonDenied(staticApi, 404);
  }
});

test('replaced document versions remain protected across roles', async () => {
  const docId = state.documents[1].id;
  const assertDenied = (response, status) => {
    assert.equal(response.status, status);
    assert.match(response.headers['content-type'] || '', /application\/json/);
    assert.ok(!Buffer.isBuffer(response.body));
  };
  const assertImage = (response) => {
    assert.match(response.headers['content-type'] || '', /image\/png/);
    assert.ok(Buffer.isBuffer(response.body) && response.body.length > 0);
  };

  const owningOwnerAgent = request.agent(app);
  await owningOwnerAgent
    .post('/api/auth/login')
    .send({ email: 'owner1@gmail.com', password: 'pw' })
    .expect(200);
  const unassignedOfficer = request.agent(app);
  await unassignedOfficer
    .post('/api/auth/login')
    .send({ email: 'officer2@test.local', password: 'Officer@12345' })
    .expect(200);

  const metadata = await owningOwnerAgent.get(`/api/documents/${docId}`).expect(200);
  const versions = metadata.body.document.versions || [];
  assert.ok(versions.length >= 2, 'replaced document should expose version history');
  const versionIds = versions.map((version) => version.id).filter(Boolean);
  assert.ok(versionIds.length >= 2, 'version IDs should be available');
  const previousVersionId = versionIds[0];
  const currentVersionId = metadata.body.document.currentVersionId || versionIds[versionIds.length - 1];

  await state.otherBusinessAgent.get(`/api/documents/${docId}`).expect(403);
  await state.otherBusinessAgent.get(`/api/documents/${docId}/download`).expect(403);
  await unassignedOfficer.get(`/api/documents/${docId}`).expect(403);
  await unassignedOfficer.get(`/api/documents/${docId}/download`).expect(403);

  for (const versionId of [previousVersionId, currentVersionId]) {
    const ownerVersion = await owningOwnerAgent
      .get(`/api/documents/${docId}/download`)
      .query({ versionId })
      .expect(200);
    assertImage(ownerVersion);

    const ownerAttachment = await owningOwnerAgent
      .get(`/api/documents/${docId}/download`)
      .query({ versionId, download: '1' })
      .expect(200);
    assert.match(ownerAttachment.headers['content-disposition'] || '', /^attachment/i);

    const assignedVersion = await state.officerAgent
      .get(`/api/documents/${docId}/download`)
      .query({ versionId })
      .expect(200);
    assertImage(assignedVersion);

    const adminVersion = await state.adminAgent
      .get(`/api/documents/${docId}/download`)
      .query({ versionId })
      .expect(200);
    assertImage(adminVersion);

    const otherVersion = await state.otherBusinessAgent
      .get(`/api/documents/${docId}/download`)
      .query({ versionId })
      .expect(403);
    assertDenied(otherVersion, 403);

    const otherAttachment = await state.otherBusinessAgent
      .get(`/api/documents/${docId}/download`)
      .query({ versionId, download: '1' })
      .expect(403);
    assertDenied(otherAttachment, 403);

    const officerVersion = await unassignedOfficer
      .get(`/api/documents/${docId}/download`)
      .query({ versionId })
      .expect(403);
    assertDenied(officerVersion, 403);
  }
});

test('origin validation rejects unknown origins with 403 and allows configured origins', async () => {
  const validOrigin = (process.env.CLIENT_URL || 'http://localhost:5173').split(',')[0].trim();

  const blockedGet = await request(app)
    .get('/api/health')
    .set('Origin', 'https://evil.example')
    .expect(403);
  assert.equal(blockedGet.body.message, 'Request origin is not allowed.');

  const blockedWrite = await request(app)
    .post('/api/auth/register')
    .set('Origin', 'https://evil.example')
    .send({ name: 'Blocked Origin', email: 'blocked.origin@test.local', password: '1' })
    .expect(403);
  assert.equal(blockedWrite.body.message, 'Request origin is not allowed.');

  await request(app)
    .get('/api/health')
    .set('Origin', validOrigin)
    .expect(200);

  const allowedWrite = await request(app)
    .post('/api/auth/login')
    .set('Origin', validOrigin)
    .send({ email: 'origin.check@example.com', password: 'x' });
  assert.equal(allowedWrite.status, 401);
});

test('changing an officer to business clears their department and department assignment', async () => {
  const suffix = `${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}`;
  const departmentResponse = await state.adminAgent
    .post('/api/admin/departments')
    .send({ name: `Demotion Audit Dept ${suffix}`, description: 'Regression test department' })
    .expect(201);
  const departmentId = departmentResponse.body.department.id;
  const departmentName = departmentResponse.body.department.name;

  const officerResponse = await state.adminAgent
    .post('/api/admin/users')
    .send({
      name: 'Demotion Audit Officer',
      email: `demote.${suffix}@test.local`,
      password: '1',
      role: 'officer',
      department: departmentId,
    })
    .expect(201);
  const officerId = officerResponse.body.user.id;
  assert.equal(officerResponse.body.user.department, departmentName);

  let departments = await state.adminAgent.get('/api/admin/departments').expect(200);
  let department = departments.body.departments.find((item) => item.id === departmentId);
  assert.ok(department.officerIds.includes(officerId));

  const updated = await state.adminAgent
    .patch(`/api/admin/users/${officerId}`)
    .send({ role: 'business' })
    .expect(200);
  assert.equal(updated.body.user.role, 'business');
  assert.equal(updated.body.user.department, '');
  assert.equal(updated.body.user.departmentId, null);

  departments = await state.adminAgent.get('/api/admin/departments').expect(200);
  department = departments.body.departments.find((item) => item.id === departmentId);
  assert.equal(department.officerIds.includes(officerId), false);
});

test('promoting a user to officer requires a valid department and updates assignment', async () => {
  const suffix = `${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}`;
  const departmentResponse = await state.adminAgent
    .post('/api/admin/departments')
    .send({ name: `Promotion Audit Dept ${suffix}`, description: 'Regression test department' })
    .expect(201);
  const departmentId = departmentResponse.body.department.id;
  const departmentName = departmentResponse.body.department.name;

  const businessResponse = await state.adminAgent
    .post('/api/admin/users')
    .send({
      name: 'Promotion Audit User',
      email: `promote.${suffix}@test.local`,
      password: '1',
      role: 'business',
    })
    .expect(201);
  const userId = businessResponse.body.user.id;

  const missingDepartment = await state.adminAgent
    .patch(`/api/admin/users/${userId}`)
    .send({ role: 'officer' })
    .expect(400);
  assert.match(missingDepartment.body.message, /department/i);

  const invalidDepartment = await state.adminAgent
    .patch(`/api/admin/users/${userId}`)
    .send({ role: 'officer', department: new mongoose.Types.ObjectId().toString() })
    .expect(400);
  assert.match(invalidDepartment.body.message, /department/i);

  const unchanged = await state.adminAgent.get('/api/admin/users').expect(200);
  assert.equal(unchanged.body.users.find((user) => user.id === userId).role, 'business');

  const promoted = await state.adminAgent
    .patch(`/api/admin/users/${userId}`)
    .send({ role: 'officer', department: departmentId })
    .expect(200);
  assert.equal(promoted.body.user.role, 'officer');
  assert.equal(promoted.body.user.department, departmentName);

  const departments = await state.adminAgent.get('/api/admin/departments').expect(200);
  const department = departments.body.departments.find((item) => item.id === departmentId);
  assert.ok(department.officerIds.includes(userId));
});

test('category deletion is blocked while referenced by a workflow', async () => {
  const suffix = `${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}`;
  const category = `Workflow Guard Category ${suffix}`;

  await state.adminAgent
    .post('/api/admin/categories')
    .send({ name: category })
    .expect(201);

  const workflowResponse = await state.adminAgent
    .post('/api/admin/workflows')
    .send({
      name: `Workflow Guard ${suffix}`,
      category,
      active: true,
      stages: [{ name: 'Review', department: state.department.name }],
    })
    .expect(201);

  const blocked = await state.adminAgent
    .delete(`/api/admin/categories/${encodeURIComponent(category)}`)
    .expect(409);
  assert.match(blocked.body.message, /workflow/i);

  const categories = await state.adminAgent.get('/api/admin/categories').expect(200);
  assert.ok(categories.body.categories.includes(category));

  await state.adminAgent
    .delete(`/api/admin/workflows/${workflowResponse.body.workflow.id}`)
    .expect(200);

  await state.adminAgent
    .delete(`/api/admin/categories/${encodeURIComponent(category)}`)
    .expect(200);
});

test('application updates merge partial applicant and formValues details', async () => {
  await state.businessAgent
    .post('/api/auth/login')
    .send({ email: 'owner1@gmail.com', password: 'pw' })
    .expect(200);

  const created = await state.businessAgent
    .post('/api/applications')
    .send({
      businessId: state.business.id,
      approvalId: state.secondApprovalId,
      applicant: {
        fullName: 'Merge Test Applicant',
        email: 'merge.applicant@test.local',
        phone: '+91 9000000044',
        designation: 'Owner',
        idType: 'PAN (demo)',
        idNumber: 'ABCDE1234F',
        correspondenceAddress: '101 Merge Street, Pune 411001',
      },
      formValues: {
        applicationPurpose: 'New approval / registration',
        operationalNotes: 'Keep these notes.',
        customPreserved: 'keep',
      },
    })
    .expect(201);
  const applicationId = created.body.application.applicationId;

  const applicantUpdate = await state.businessAgent
    .put(`/api/applications/${applicationId}`)
    .send({ applicant: { designation: 'Managing Director' } })
    .expect(200);
  assert.equal(applicantUpdate.body.application.applicantDesignation, 'Managing Director');
  assert.equal(applicantUpdate.body.application.applicantFullName, 'Merge Test Applicant');
  assert.equal(applicantUpdate.body.application.applicantEmail, 'merge.applicant@test.local');
  assert.equal(applicantUpdate.body.application.applicantPhone, '+91 9000000044');
  assert.equal(applicantUpdate.body.application.applicantIdType, 'PAN (demo)');
  assert.equal(applicantUpdate.body.application.applicantIdNumber, 'ABCDE1234F');
  assert.equal(applicantUpdate.body.application.correspondenceAddress, '101 Merge Street, Pune 411001');
  assert.equal(applicantUpdate.body.application.formValues.operationalNotes, 'Keep these notes.');
  assert.equal(applicantUpdate.body.application.formValues.customPreserved, 'keep');

  const formUpdate = await state.businessAgent
    .put(`/api/applications/${applicationId}`)
    .send({ formValues: { operationalNotes: 'Updated partial notes.' } })
    .expect(200);
  assert.equal(formUpdate.body.application.applicantFullName, 'Merge Test Applicant');
  assert.equal(formUpdate.body.application.applicantDesignation, 'Managing Director');
  assert.equal(formUpdate.body.application.formValues.applicationPurpose, 'New approval / registration');
  assert.equal(formUpdate.body.application.formValues.customPreserved, 'keep');
  assert.equal(formUpdate.body.application.formValues.operationalNotes, 'Updated partial notes.');
});

test('application draft creation and updates are audit logged', async () => {
  await state.businessAgent
    .post('/api/auth/login')
    .send({ email: 'owner1@gmail.com', password: 'pw' })
    .expect(200);
  const me = await state.businessAgent.get('/api/auth/me').expect(200);

  const created = await state.businessAgent
    .post('/api/applications')
    .send({
      businessId: state.business.id,
      approvalId: state.secondApprovalId,
      applicant: {
        fullName: 'Audit Draft Applicant',
        email: 'audit.draft@test.local',
        phone: '+91 9000000045',
        designation: 'Owner',
        idType: 'PAN (demo)',
        idNumber: 'ABCDE1234F',
        correspondenceAddress: '101 Audit Draft Street, Pune 411001',
      },
      formValues: { applicationPurpose: 'New approval / registration', operationalNotes: 'Initial.' },
    })
    .expect(201);
  const applicationId = created.body.application.applicationId;
  const applicationNumber = created.body.application.id;

  await state.businessAgent
    .put(`/api/applications/${applicationId}`)
    .send({ formValues: { operationalNotes: 'Updated audit draft.' } })
    .expect(200);

  const audit = await state.adminAgent
    .get('/api/admin/audit-logs')
    .query({ search: applicationNumber })
    .expect(200);
  const applicationLogs = audit.body.logs.filter((log) => log.targetId === applicationId);
  const createdLog = applicationLogs.find((log) => log.action === 'Application draft created');
  const updatedLog = applicationLogs.find((log) => log.action === 'Application draft updated');
  assert.ok(createdLog, 'draft created audit log missing');
  assert.ok(updatedLog, 'draft updated audit log missing');
  assert.equal(createdLog.actorId, me.body.user.id);
  assert.equal(updatedLog.actorId, me.body.user.id);
  assert.equal(createdLog.targetType, 'Application');
  assert.equal(updatedLog.targetType, 'Application');
});

test('manual document upload rejects an application belonging to another business', async () => {
  await state.businessAgent
    .post('/api/auth/login')
    .send({ email: 'owner1@gmail.com', password: 'pw' })
    .expect(200);
  const suffix = `${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}`;

  const otherBusiness = await state.businessAgent
    .post('/api/businesses')
    .send({
      businessName: `Document Mismatch Business ${suffix}`,
      category: 'Retail/Shops',
      businessType: 'Partnership',
      description: 'Regression test business',
      state: 'Maharashtra',
      district: 'Pune',
      city: 'Pune',
      pincode: '411003',
      fullAddress: '202 Mismatch Road, Pune 411003',
      registrationNumber: `DOC-MISMATCH-${suffix}`,
    })
    .expect(201);

  const mismatch = await state.businessAgent
    .post('/api/documents')
    .field('businessId', otherBusiness.body.business.id)
    .field('applicationId', state.applicationId)
    .attach('file', PDF_BUFFER, { filename: 'mismatch.pdf', contentType: 'application/pdf' })
    .expect(403);
  assert.match(mismatch.body.message, /does not belong to this business/i);

  const matching = await state.businessAgent
    .post('/api/documents')
    .field('businessId', state.business.id)
    .field('applicationId', state.applicationId)
    .attach('file', PDF_BUFFER, { filename: 'matching.pdf', contentType: 'application/pdf' })
    .expect(201);
  assert.equal(matching.body.document.application, state.applicationId);
});

test('officer document verification validates application/document match and assignment', async () => {
  const secondApplication = await state.adminAgent
    .get(`/api/admin/applications/${state.secondApplicationId}`)
    .expect(200);
  const secondDocumentId = secondApplication.body.application.documentList?.[0]?.id;
  assert.ok(secondDocumentId, 'second application document missing');

  const mismatch = await state.officerAgent
    .patch(`/api/officer/applications/${state.secondApplicationId}/documents/${state.documents[0].id}`)
    .send({ status: 'verified' })
    .expect(400);
  assert.match(mismatch.body.message, /does not belong to the specified application/i);

  const unassigned = await state.officerAgent
    .patch(`/api/officer/applications/${state.secondApplicationId}/documents/${secondDocumentId}`)
    .send({ status: 'verified' })
    .expect(403);
  assert.match(unassigned.body.message, /assigned to you/i);

  const valid = await state.officerAgent
    .patch(`/api/officer/applications/${state.applicationId}/documents/${state.documents[0].id}`)
    .send({ status: 'verified' })
    .expect(200);
  assert.equal(valid.body.document.verificationStatus, 'verified');
});

test('assigned officer can preview and download the actual PDF; unauthorized officer is denied', async () => {
  const docId = state.documents[0].id;

  const metadata = await state.officerAgent.get(`/api/documents/${docId}`).expect(200);
  assert.equal(metadata.body.document.id, docId);
  assert.equal(metadata.body.document.originalName, 'registration.pdf');

  const businessPreview = await state.businessAgent.get(`/api/documents/${docId}/download`).expect(200);
  assert.match(businessPreview.headers['content-type'], /application\/pdf/);
  assert.match(businessPreview.headers['content-disposition'], /^inline/i);
  assert.match(businessPreview.headers['content-disposition'], /registration\.pdf/);

  const officerPreview = await state.officerAgent.get(`/api/documents/${docId}/download`).expect(200);
  assert.match(officerPreview.headers['content-type'], /application\/pdf/);
  assert.match(officerPreview.headers['content-disposition'], /^inline/i);
  const officerBody = Buffer.isBuffer(officerPreview.body)
    ? officerPreview.body
    : Buffer.from(officerPreview.text || '', 'latin1');
  assert.ok(
    officerBody.subarray(0, 5).equals(Buffer.from('%PDF-')),
    'officer preview endpoint must stream the stored PDF content',
  );

  const officerDownload = await state.officerAgent
    .get(`/api/documents/${docId}/download?download=1`)
    .expect(200);
  assert.match(officerDownload.headers['content-disposition'], /^attachment/i);

  const versionId = state.documents[0].versions?.[0]?.id;
  if (versionId) {
    const versionPreview = await state.officerAgent
      .get(`/api/documents/${docId}/download`)
      .query({ versionId })
      .expect(200);
    assert.match(versionPreview.headers['content-type'], /application\/pdf/);
  }

  const unauthorized = request.agent(app);
  await unauthorized
    .post('/api/auth/login')
    .send({ email: 'officer2@test.local', password: 'Officer@12345' })
    .expect(200);
  await unauthorized.get(`/api/documents/${docId}`).expect(403);
  await unauthorized.get(`/api/documents/${docId}/download`).expect(403);
  await unauthorized
    .patch(`/api/officer/applications/${state.applicationId}/documents/${docId}`)
    .send({ status: 'verified' })
    .expect(403);
});

test('document verification status is synchronized across business and officer portals', async () => {
  const docId = state.documents[0].id;

  const verified = await state.officerAgent
    .patch(`/api/officer/applications/${state.applicationId}/documents/${docId}`)
    .send({ status: 'requires_correction', officerRemarks: 'Sync check remark.' })
    .expect(200);
  assert.equal(verified.body.document.verificationStatus, 'requires_correction');
  assert.equal(verified.body.document.status, 'requires_correction');
  assert.equal(verified.body.application.documentReviews?.[docId]?.status, 'requires_correction');
  assert.equal(verified.body.application.documentReviews?.[docId]?.reviewRemark, 'Sync check remark.');

  const businessDocuments = await state.businessAgent.get('/api/documents').expect(200);
  const businessDoc = businessDocuments.body.documents.find((document) => document.id === docId);
  assert.equal(businessDoc.status, 'requires_correction');
  assert.equal(businessDoc.reviewRemark, 'Sync check remark.');

  const businessApplication = await state.businessAgent
    .get(`/api/applications/${state.applicationId}`)
    .expect(200);
  assert.equal(businessApplication.body.application.documentReviews?.[docId]?.status, 'requires_correction');
  const businessAppDoc = businessApplication.body.application.documentList.find((document) => document.id === docId);
  assert.equal(businessAppDoc.status, 'requires_correction');

  const officerApplication = await state.officerAgent
    .get(`/api/officer/applications/${state.applicationId}`)
    .expect(200);
  assert.equal(officerApplication.body.application.documentReviews?.[docId]?.status, 'requires_correction');
  const officerAppDoc = officerApplication.body.application.documentList.find((document) => document.id === docId);
  assert.equal(officerAppDoc.status, 'requires_correction');

  const officerDocuments = await state.officerAgent.get('/api/documents').expect(200);
  const officerDoc = officerDocuments.body.documents.find((document) => document.id === docId);
  assert.equal(officerDoc.status, 'requires_correction');

  const preview = await state.businessAgent.get(`/api/documents/${docId}/download`).expect(200);
  assert.match(preview.headers['content-type'], /application\/pdf/);

  const restored = await state.officerAgent
    .patch(`/api/officer/applications/${state.applicationId}/documents/${docId}`)
    .send({ status: 'verified' })
    .expect(200);
  assert.equal(restored.body.document.verificationStatus, 'verified');
});

test('unavailable document files return a clear error for business and assigned officer', async () => {
  await state.businessAgent
    .post('/api/auth/login')
    .send({ email: 'owner1@gmail.com', password: 'pw' })
    .expect(200);

  const uploaded = await state.businessAgent
    .post('/api/documents')
    .field('businessId', state.business.id)
    .field('applicationId', state.applicationId)
    .attach('file', PDF_BUFFER, { filename: 'missing-on-disk.pdf', contentType: 'application/pdf' })
    .expect(201);
  const missingDoc = uploaded.body.document;
  fs.unlinkSync(path.resolve(uploadDir, missingDoc.storedFileName));

  const businessMissing = await state.businessAgent
    .get(`/api/documents/${missingDoc.id}/download`)
    .expect(404);
  assert.match(businessMissing.body.message, /not available on the server/i);

  const officerMissing = await state.officerAgent
    .get(`/api/documents/${missingDoc.id}/download`)
    .expect(404);
  assert.match(officerMissing.body.message, /not available on the server/i);

  const metadata = await state.officerAgent.get(`/api/documents/${missingDoc.id}`).expect(200);
  assert.equal(metadata.body.document.id, missingDoc.id);

  await state.adminAgent.delete(`/api/documents/${missingDoc.id}`).expect(200);
});

test('login response includes a saved avatar data URL', async () => {
  const suffix = `${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}`;
  const agent = request.agent(app);
  const email = `avatar.check.${suffix}@test.local`;
  const avatarDataUrl = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAFgwJ/lQnGAAAAAElFTkSuQmCC';

  await agent
    .post('/api/auth/register')
    .send({ name: 'Avatar Check User', email, password: '1', role: 'business' })
    .expect(201);
  await agent.post('/api/auth/login').send({ email, password: '1' }).expect(200);
  const updated = await agent
    .put('/api/auth/profile')
    .send({ avatarDataUrl })
    .expect(200);
  assert.equal(updated.body.user.avatarDataUrl, avatarDataUrl);
  await agent.post('/api/auth/logout').expect(200);

  const login = await agent.post('/api/auth/login').send({ email, password: '1' }).expect(200);
  assert.equal(login.body.user.avatarDataUrl, avatarDataUrl);
});

function extractCookieToken(setCookieHeaders) {
  const cookie = (setCookieHeaders || []).find((header) => header.startsWith('bizflow_token='));
  if (!cookie) return null;
  return cookie.split(';')[0].slice('bizflow_token='.length);
}

test('password change and logout invalidate previously issued tokens', async () => {
  const suffix = `${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}`;
  const email = `session.invalidate.${suffix}@test.local`;
  const agent = request.agent(app);

  await agent
    .post('/api/auth/register')
    .send({ name: 'Session Invalidation User', email, password: 'first-password' })
    .expect(201);

  const login = await agent.post('/api/auth/login').send({ email, password: 'first-password' }).expect(200);
  const firstToken = extractCookieToken(login.headers['set-cookie']);
  assert.ok(firstToken, 'login did not issue a cookie');

  await request(app)
    .get('/api/auth/me')
    .set('Authorization', `Bearer ${firstToken}`)
    .expect(200);

  const changed = await agent
    .put('/api/auth/password')
    .send({ currentPassword: 'first-password', newPassword: 'second-password' })
    .expect(200);
  const secondToken = extractCookieToken(changed.headers['set-cookie']);
  assert.ok(secondToken, 'password change did not reissue the current session cookie');
  assert.notEqual(secondToken, firstToken);

  await request(app)
    .get('/api/auth/me')
    .set('Authorization', `Bearer ${firstToken}`)
    .expect(401);
  await request(app)
    .get('/api/auth/me')
    .set('Authorization', `Bearer ${secondToken}`)
    .expect(200);
  await agent.get('/api/auth/me').expect(200);

  await agent.post('/api/auth/logout').expect(200);
  await request(app)
    .get('/api/auth/me')
    .set('Authorization', `Bearer ${secondToken}`)
    .expect(401);
  await agent.get('/api/auth/me').expect(401);
});

test('uploads with spoofed file signatures are rejected', async () => {
  await state.businessAgent
    .post('/api/auth/login')
    .send({ email: 'owner1@gmail.com', password: 'pw' })
    .expect(200);

  const draft = await state.businessAgent
    .post('/api/applications')
    .send({
      businessId: state.business.id,
      approvalId: state.secondApprovalId,
      applicant: { fullName: 'Spoof Upload Owner', email: 'spoof@test.local', phone: '+91 9000000055' },
      formValues: { applicationPurpose: 'New approval / registration' },
    })
    .expect(201);
  const draftId = draft.body.application.applicationId;

  const spoofed = await state.businessAgent
    .post(`/api/applications/${draftId}/documents`)
    .field('slotId', 'req-spoof')
    .field('slotLabel', 'Demo Doc A')
    .attach('files', Buffer.from('<html><script>alert(1)</script></html>'), {
      filename: 'fake.pdf',
      contentType: 'application/pdf',
    })
    .expect(400);
  assert.match(spoofed.body.message, /declared file type/i);

  await state.businessAgent.delete(`/api/applications/${draftId}`).expect(200);
});

test('application number collisions are retried with a fresh number', async () => {
  const base = {
    business: state.business.id,
    submittedBy: state.admin._id,
    approval: state.approval.id,
    approvalName: 'Collision Retry Test',
    status: 'Draft',
  };
  const existing = await Application.create({ ...base, applicationNumber: 'BF-COLLISION-TEST-1' });
  let calls = 0;
  const generated = () => {
    const sequence = ['BF-COLLISION-TEST-1', 'BF-COLLISION-TEST-2'];
    const value = sequence[Math.min(calls, sequence.length - 1)];
    calls += 1;
    return value;
  };

  const created = await createApplicationWithUniqueNumber(base, { attempts: 3, generateNumber: generated });
  assert.equal(created.applicationNumber, 'BF-COLLISION-TEST-2');
  assert.equal(calls, 2);

  await created.deleteOne();
  await existing.deleteOne();
});

test('inactive approvals stay hidden from non-admins even with query overrides', async () => {
  await state.businessAgent
    .post('/api/auth/login')
    .send({ email: 'owner1@gmail.com', password: 'pw' })
    .expect(200);

  const injected = await state.businessAgent
    .get('/api/approvals')
    .query({ 'status[$ne]': 'inactive', includeInactive: '1' })
    .expect(200);
  assert.equal(injected.body.approvals.some((item) => item.id === state.approval.id), false);

  await state.businessAgent.get(`/api/approvals/${state.approval.id}`).expect(404);
  await state.adminAgent
    .get(`/api/approvals/${state.approval.id}`)
    .expect(200);
});

test('safe upload paths reject traversal and directory components', () => {
  assert.equal(safeUploadPath('../secret.txt'), null);
  assert.equal(safeUploadPath('..\\secret.txt'), null);
  assert.equal(safeUploadPath('..'), null);
  assert.equal(safeUploadPath('nested/file.pdf'), null);
  assert.equal(safeUploadPath('file\0.pdf'), null);
  const safe = safeUploadPath('1234567890abcdef.pdf');
  assert.ok(safe);
  assert.ok(path.basename(safe) === '1234567890abcdef.pdf');
});

test('retention cleanup removes only old read notifications and old audit logs', async () => {
  const old = new Date(Date.now() - 400 * 24 * 60 * 60 * 1000);
  const recent = new Date();
  const cutoff = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);
  const tag = `${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}`;

  const oldRead = await Notification.create({
    recipient: state.admin._id,
    title: `Old read ${tag}`,
    message: 'Old read notification',
    isRead: true,
    createdAt: old,
    updatedAt: old,
  });
  const oldUnread = await Notification.create({
    recipient: state.admin._id,
    title: `Old unread ${tag}`,
    message: 'Old unread notification',
    isRead: false,
    createdAt: old,
    updatedAt: old,
  });
  const oldBroadcast = await Notification.create({
    recipient: null,
    title: `Old broadcast ${tag}`,
    message: 'Old broadcast notification',
    audience: 'Everyone',
    active: true,
    createdAt: old,
    updatedAt: old,
  });
  const recentRead = await Notification.create({
    recipient: state.admin._id,
    title: `Recent read ${tag}`,
    message: 'Recent read notification',
    isRead: true,
    createdAt: recent,
  });
  const oldAudit = await AuditLog.create({
    performedBy: state.admin._id,
    action: `Old audit ${tag}`,
    timestamp: old,
    createdAt: old,
    updatedAt: old,
  });
  const recentAudit = await AuditLog.create({
    performedBy: state.admin._id,
    action: `Recent audit ${tag}`,
    timestamp: recent,
  });

  try {
    const dryRun = await cleanupOldNotifications({ cutoff, dryRun: true });
    assert.ok(dryRun.matchedCount >= 1);
    assert.equal(dryRun.deletedCount, 0);

    const notificationResult = await cleanupOldNotifications({ cutoff });
    assert.ok(notificationResult.deletedCount >= 1);
    assert.equal(await Notification.exists({ _id: oldRead._id }), null);
    assert.ok(await Notification.exists({ _id: oldUnread._id }));
    assert.ok(await Notification.exists({ _id: oldBroadcast._id }));
    assert.ok(await Notification.exists({ _id: recentRead._id }));

    const auditResult = await cleanupOldAuditLogs({ cutoff });
    assert.ok(auditResult.deletedCount >= 1);
    assert.equal(await AuditLog.exists({ _id: oldAudit._id }), null);
    assert.ok(await AuditLog.exists({ _id: recentAudit._id }));
  } finally {
    await Notification.deleteMany({ _id: { $in: [oldRead._id, oldUnread._id, oldBroadcast._id, recentRead._id] } });
    await AuditLog.deleteMany({ _id: { $in: [oldAudit._id, recentAudit._id] } });
  }
});

test('environment validation rejects weak, placeholder, or non-HTTPS production configuration', () => {
  const keys = ['NODE_ENV', 'JWT_SECRET', 'MONGO_URI', 'CLIENT_URL', 'JWT_EXPIRES_IN', 'COOKIE_SAMESITE', 'TRUST_PROXY', 'MONGO_SERVER_SELECTION_TIMEOUT_MS'];
  const saved = {};
  for (const key of keys) {
    saved[key] = Object.prototype.hasOwnProperty.call(process.env, key) ? process.env[key] : undefined;
  }

  try {
    process.env.NODE_ENV = 'production';
    process.env.MONGO_URI = 'mongodb://127.0.0.1:27017/bizflow_validation_test';
    process.env.JWT_EXPIRES_IN = '7d';
    process.env.COOKIE_SAMESITE = 'lax';
    process.env.TRUST_PROXY = 'false';
    process.env.CLIENT_URL = 'https://app.example.com';

    process.env.JWT_SECRET = 'too-short';
    assert.throws(() => validateEnv(), /JWT_SECRET must be at least 32 characters/);

    process.env.JWT_SECRET = 'replace_with_a_long_random_secret_at_least_32_chars';
    assert.throws(() => validateEnv(), /placeholder/);

    process.env.JWT_SECRET = 'a_real_production_secret_value_1234567890abcdef';
    process.env.CLIENT_URL = 'http://app.example.com';
    assert.throws(() => validateEnv(), /HTTPS/);

    process.env.CLIENT_URL = 'https://app.example.com';
    const config = validateEnv();
    assert.equal(config.isProduction, true);
    assert.deepEqual(config.origins, ['https://app.example.com']);

    process.env.MONGO_SERVER_SELECTION_TIMEOUT_MS = '0';
    assert.throws(() => validateEnv(), /MONGO_SERVER_SELECTION_TIMEOUT_MS must be a positive integer/);
  } finally {
    for (const key of keys) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  }
});

test('admin application search matches IDs, business, approval, department, officer and combined filters', async () => {
  const { default: Business } = await import('../models/Business.js');
  const { default: Department } = await import('../models/Department.js');
  const { default: ApprovalCatalogue } = await import('../models/ApprovalCatalogue.js');
  const tag = `${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}`;

  const alphaDepartment = await Department.create({
    departmentName: `Search Alpha Department ${tag}`,
    description: 'Search regression fixture department.',
    status: 'active',
  });
  const betaDepartment = await Department.create({
    departmentName: `Search Beta Department ${tag}`,
    description: 'Search regression fixture department.',
    status: 'active',
  });
  const alphaApproval = await ApprovalCatalogue.create({
    approvalName: `Search Alpha Permit ${tag}`,
    department: alphaDepartment._id,
    businessCategory: ['Retail/Shops'],
    requiredDocuments: ['Fixture document (demo)'],
    status: 'potential',
  });
  const betaApproval = await ApprovalCatalogue.create({
    approvalName: `Search Beta Licence ${tag}`,
    department: betaDepartment._id,
    businessCategory: ['Retail/Shops'],
    requiredDocuments: ['Fixture document (demo)'],
    status: 'potential',
  });
  const alphaBusiness = await Business.create({
    owner: state.admin._id,
    businessName: `Search Alpha Retail ${tag}`,
    category: 'Retail/Shops',
    businessType: 'Partnership',
    address: '101 Search Street',
    district: 'Pune',
    city: 'Pune',
    state: 'Maharashtra',
    pincode: '411001',
    registrationNumber: `SEARCH-REG-A-${tag}`,
  });
  const betaBusiness = await Business.create({
    owner: state.admin._id,
    businessName: `Search Beta Services ${tag}`,
    category: 'Retail/Shops',
    businessType: 'Partnership',
    address: '102 Search Street',
    district: 'Pune',
    city: 'Pune',
    state: 'Maharashtra',
    pincode: '411001',
    registrationNumber: `SEARCH-REG-B-${tag}`,
  });
  const searchOfficer = await User.create({
    name: `Search Officer ${tag}`,
    email: `search.officer.${tag}@test.local`,
    password: 'Officer@12345',
    role: 'officer',
    department: alphaDepartment._id,
    accountStatus: 'active',
  });

  const submittedNumber = 'BF-2026-900100111';
  const approvedNumber = 'BF-2026-900100222';
  const draftNumber = 'BF-2026-900100333';
  const officerNumber = 'BF-2026-900100444';
  const createdNumbers = [submittedNumber, approvedNumber, draftNumber, officerNumber];
  const base = {
    submittedBy: state.admin._id,
    submittedAt: new Date(),
  };

  try {
    await Application.create([
      {
        ...base,
        applicationNumber: submittedNumber,
        business: alphaBusiness._id,
        approval: alphaApproval._id,
        approvalName: alphaApproval.approvalName,
        department: alphaDepartment._id,
        assignedOfficer: searchOfficer._id,
        status: 'Submitted',
      },
      {
        ...base,
        applicationNumber: approvedNumber,
        business: alphaBusiness._id,
        approval: betaApproval._id,
        approvalName: betaApproval.approvalName,
        department: betaDepartment._id,
        status: 'Approved',
      },
      {
        ...base,
        applicationNumber: draftNumber,
        business: alphaBusiness._id,
        approval: alphaApproval._id,
        approvalName: alphaApproval.approvalName,
        department: alphaDepartment._id,
        assignedOfficer: searchOfficer._id,
        status: 'Draft',
      },
      {
        ...base,
        applicationNumber: officerNumber,
        business: betaBusiness._id,
        approval: alphaApproval._id,
        approvalName: alphaApproval.approvalName,
        department: alphaDepartment._id,
        assignedOfficer: searchOfficer._id,
        status: 'Approved',
      },
    ]);

    const search = async (query) => {
      const response = await state.adminAgent
        .get('/api/admin/applications')
        .query({ limit: 500, ...query })
        .expect(200);
      return response.body.applications.map((item) => item.applicationNumber);
    };

    // Full and partial application IDs, case-insensitive and trimmed.
    assert.deepEqual(await search({ search: submittedNumber }), [submittedNumber]);
    assert.deepEqual(await search({ search: '900100111' }), [submittedNumber]);
    assert.deepEqual(await search({ search: `  ${submittedNumber.toLowerCase()}  ` }), [submittedNumber]);

    // Business name, approval name, department name and assigned officer name.
    assert.deepEqual(
      (await search({ search: `  search alpha retail ${tag}  ` })).sort(),
      [submittedNumber, approvedNumber].sort(),
    );
    assert.deepEqual(
      (await search({ search: `search alpha permit ${tag}` })).sort(),
      [submittedNumber, officerNumber].sort(),
    );
    assert.deepEqual(
      (await search({ search: `  search alpha department ${tag}  ` })).sort(),
      [submittedNumber, officerNumber].sort(),
    );
    assert.deepEqual(
      (await search({ search: `  search officer ${tag}  ` })).sort(),
      [submittedNumber, officerNumber].sort(),
    );

    // Drafts remain excluded from admin results.
    assert.deepEqual(await search({ search: draftNumber }), []);

    // Search combined with status and department filters.
    assert.deepEqual(
      await search({ search: 'Alpha', status: 'approved', department: betaDepartment.departmentName }),
      [approvedNumber],
    );
    assert.deepEqual(
      await search({ search: '900100111', status: 'submitted', department: alphaDepartment.departmentName }),
      [submittedNumber],
    );
    assert.deepEqual(
      await search({ search: approvedNumber, department: alphaDepartment.departmentName }),
      [],
    );
  } finally {
    await Application.deleteMany({ applicationNumber: { $in: createdNumbers } });
    await Business.deleteMany({ _id: { $in: [alphaBusiness._id, betaBusiness._id] } });
    await ApprovalCatalogue.deleteMany({ _id: { $in: [alphaApproval._id, betaApproval._id] } });
    await Department.deleteMany({ _id: { $in: [alphaDepartment._id, betaDepartment._id] } });
    await User.deleteMany({ _id: searchOfficer._id });
  }
});

test('application activity descriptions stay concise while preserving audit metadata and legacy records', async () => {
  const { default: Business } = await import('../models/Business.js');
  const { default: Department } = await import('../models/Department.js');
  const { default: ApprovalCatalogue } = await import('../models/ApprovalCatalogue.js');
  const tag = `${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}`;
  const applicationNumber = `BF-2026-910299${Math.floor(100 + Math.random() * 899)}`;

  const department = await Department.create({
    departmentName: `Activity Description Department ${tag}`,
    description: 'Activity regression fixture department.',
    status: 'active',
  });
  const approval = await ApprovalCatalogue.create({
    approvalName: `Activity Description Approval ${tag}`,
    department: department._id,
    businessCategory: ['Retail/Shops'],
    requiredDocuments: ['Fixture document (demo)'],
    status: 'potential',
  });
  const business = await Business.create({
    owner: state.admin._id,
    businessName: `Activity Description Business ${tag}`,
    category: 'Retail/Shops',
    businessType: 'Partnership',
    address: '103 Activity Street',
    district: 'Pune',
    city: 'Pune',
    state: 'Maharashtra',
    pincode: '411001',
    registrationNumber: `ACTIVITY-REG-${tag}`,
  });
  const officerName = `Activity Officer ${tag}`;
  const officer = await User.create({
    name: officerName,
    email: `activity.officer.${tag}@test.local`,
    password: 'Officer@12345',
    role: 'officer',
    department: department._id,
    accountStatus: 'active',
  });

  const hugeReason = [
    applicationNumber,
    'Shop & Establishment Registration Enquiry (Demo)',
    `${business.businessName} Â· ${department.departmentName}`,
    '',
    'Business profile',
    'Business name',
    business.businessName,
    'Approval details',
    'Description',
    'DEMO DATA only. Not an official listing or a determination of coverage.'.repeat(12),
  ].join('\n');

  const application = await Application.create({
    applicationNumber,
    business: business._id,
    submittedBy: state.admin._id,
    approval: approval._id,
    approvalName: approval.approvalName,
    department: department._id,
    assignedOfficer: officer._id,
    status: 'Submitted',
    submittedAt: new Date(),
  });

  const expectedDescription = `Application ${applicationNumber} moved to Under Review.`;
  const legacyTimestamp = new Date('2026-12-23T18:53:43.274Z');
  const legacyBlob = `${applicationNumber} â€” ${hugeReason}`;
  const createdAuditIds = [];
  const officerAgent = request.agent(app);

  try {
    await officerAgent
      .post('/api/auth/login')
      .send({ email: `activity.officer.${tag}@test.local`, password: 'Officer@12345' })
      .expect(200);

    const updated = await officerAgent
      .patch(`/api/officer/applications/${applicationNumber}/status`)
      .send({ status: 'Under Review', reason: hugeReason })
      .expect(200);
    assert.equal(updated.body.application.status, 'under-review');

    const latestActivity = updated.body.application.officerActivity.at(-1);
    assert.equal(latestActivity.action, 'Under review');
    assert.equal(latestActivity.detail, expectedDescription);

    const latestHistory = updated.body.application.statusHistory.at(-1);
    assert.equal(latestHistory.status, 'under-review');
    assert.ok(latestHistory.note.startsWith('Your application is now under review.'));
    assert.ok(!latestHistory.note.includes('\n'));
    assert.ok(!latestHistory.note.includes('Business profile'));
    assert.ok(latestHistory.note.length < 300);

    // Admin audit log, officer detail and admin dashboard all expose the same concise description.
    const auditResponse = await state.adminAgent
      .get('/api/admin/audit-logs')
      .query({ search: applicationNumber })
      .expect(200);
    const statusLog = auditResponse.body.logs.find((log) => (
      log.action === 'Application under review' && log.targetId === application._id.toString()
    ));
    assert.ok(statusLog, 'Application under review audit log missing');
    createdAuditIds.push(statusLog.id);
    assert.equal(statusLog.detail, expectedDescription);
    assert.equal(statusLog.details, expectedDescription);
    assert.equal(statusLog.actor, officerName);
    assert.equal(statusLog.performedBy.role, 'officer');
    assert.equal(statusLog.source, 'Officer');
    assert.equal(statusLog.action, 'Application under review');
    assert.equal(statusLog.targetId, application._id.toString());
    assert.ok(statusLog.id);
    assert.equal(statusLog.timestamp, statusLog.at);

    const dashboard = await state.adminAgent.get('/api/admin/dashboard').expect(200);
    const recentEntry = dashboard.body.recentActivity.find((item) => item.id === statusLog.id);
    assert.ok(recentEntry, 'Dashboard recent activity missing the status event');
    assert.equal(recentEntry.detail, expectedDescription);
    assert.equal(recentEntry.action, 'Application under review');
    assert.equal(recentEntry.actor, officerName);

    // Legacy oversized activity and status history entries are serialized concisely without rewriting storage.
    await Application.findByIdAndUpdate(application._id, {
      $push: {
        officerActivity: {
          at: legacyTimestamp,
          officer: officer._id,
          actor: officerName,
          action: 'Under review',
          detail: legacyBlob,
          visibility: 'officer',
        },
        statusHistory: {
          status: 'Under Review',
          at: legacyTimestamp,
          note: `Your application is now under review. ${hugeReason}`,
          changedBy: officer._id,
        },
      },
    });

    const officerDetail = await officerAgent
      .get(`/api/officer/applications/${applicationNumber}`)
      .expect(200);
    const legacyActivity = officerDetail.body.application.officerActivity.find((entry) => (
      new Date(entry.at).toISOString() === legacyTimestamp.toISOString()
    ));
    assert.ok(legacyActivity, 'Legacy officer activity entry missing');
    assert.equal(legacyActivity.detail, expectedDescription);
    const legacyHistory = officerDetail.body.application.statusHistory.find((entry) => (
      new Date(entry.at).toISOString() === legacyTimestamp.toISOString()
    ));
    assert.ok(legacyHistory, 'Legacy status history entry missing');
    assert.equal(legacyHistory.note, expectedDescription);

    const storedApplication = await Application.findById(application._id);
    const storedLegacyActivity = storedApplication.officerActivity.find((entry) => (
      new Date(entry.at).toISOString() === legacyTimestamp.toISOString()
    ));
    assert.equal(storedLegacyActivity.detail, legacyBlob);

    // Legacy oversized audit log is sanitized on read; unrelated records stay untouched.
    const legacyLog = await AuditLog.create({
      performedBy: officer._id,
      action: 'Application under review',
      targetType: 'Application',
      targetId: application._id.toString(),
      details: legacyBlob,
      timestamp: legacyTimestamp,
    });
    createdAuditIds.push(legacyLog._id.toString());
    const unrelatedLog = await AuditLog.create({
      performedBy: state.admin._id,
      action: 'Unrelated concise event',
      targetType: 'Setting',
      targetId: 'unrelated',
      details: 'Short unrelated detail.',
      timestamp: new Date(),
    });
    createdAuditIds.push(unrelatedLog._id.toString());

    const legacyAuditResponse = await state.adminAgent
      .get('/api/admin/audit-logs')
      .query({ search: applicationNumber })
      .expect(200);
    const serializedLegacyLog = legacyAuditResponse.body.logs.find((log) => log.id === legacyLog._id.toString());
    assert.ok(serializedLegacyLog, 'Legacy audit log missing from response');
    assert.equal(serializedLegacyLog.detail, expectedDescription);
    assert.equal(serializedLegacyLog.details, expectedDescription);
    assert.equal(serializedLegacyLog.action, 'Application under review');
    assert.equal(serializedLegacyLog.actor, officerName);
    assert.equal(serializedLegacyLog.id, legacyLog._id.toString());
    assert.equal(new Date(serializedLegacyLog.at).toISOString(), legacyTimestamp.toISOString());

    const storedLegacyLog = await AuditLog.findById(legacyLog._id);
    assert.equal(storedLegacyLog.details, legacyBlob);

    const unrelatedResponse = await state.adminAgent
      .get('/api/admin/audit-logs')
      .query({ search: 'Unrelated concise event' })
      .expect(200);
    assert.ok(unrelatedResponse.body.logs.some((log) => (
      log.id === unrelatedLog._id.toString() && log.detail === 'Short unrelated detail.' && log.details === 'Short unrelated detail.'
    )));
  } finally {
    await Notification.deleteMany({ relatedApplication: application._id });
    await AuditLog.deleteMany({ _id: { $in: createdAuditIds.filter((id) => mongoose.Types.ObjectId.isValid(id)) } });
    await Application.deleteMany({ applicationNumber });
    await Business.deleteMany({ _id: business._id });
    await ApprovalCatalogue.deleteMany({ _id: approval._id });
    await Department.deleteMany({ _id: department._id });
    await User.deleteMany({ _id: officer._id });
  }
});

test('compliance renewal approvals extend the linked record and reject unsafe references', async () => {
  const { default: Business } = await import('../models/Business.js');
  const { default: Department } = await import('../models/Department.js');
  const { default: ApprovalCatalogue } = await import('../models/ApprovalCatalogue.js');
  const { default: ComplianceRecord } = await import('../models/ComplianceRecord.js');
  const tag = `${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}`;
  const dateOnly = (value) => (value ? new Date(value).toISOString().slice(0, 10) : '');
  const approvalPurpose = 'New approval / registration';

  const department = await Department.create({
    departmentName: `Renewal Department ${tag}`,
    description: 'Renewal regression fixture department.',
    status: 'active',
  });
  const approvalA = await ApprovalCatalogue.create({
    approvalName: `Renewal Approval A ${tag}`,
    department: department._id,
    businessCategory: ['Retail/Shops'],
    requiredDocuments: ['Fixture document (demo)'],
    status: 'potential',
  });
  const approvalB = await ApprovalCatalogue.create({
    approvalName: `Renewal Approval B ${tag}`,
    department: department._id,
    businessCategory: ['Retail/Shops'],
    requiredDocuments: ['Fixture document (demo)'],
    status: 'potential',
  });
  const owner = await User.create({
    name: `Renewal Owner ${tag}`,
    email: `renewal.owner.${tag}@test.local`,
    password: 'Owner@12345',
    role: 'business',
    accountStatus: 'active',
  });
  const officer = await User.create({
    name: `Renewal Officer ${tag}`,
    email: `renewal.officer.${tag}@test.local`,
    password: 'Officer@12345',
    role: 'officer',
    department: department._id,
    accountStatus: 'active',
  });
  const business = await Business.create({
    owner: owner._id,
    businessName: `Renewal Business ${tag}`,
    category: 'Retail/Shops',
    businessType: 'Partnership',
    address: '104 Renewal Street',
    district: 'Pune',
    city: 'Pune',
    state: 'Maharashtra',
    pincode: '411001',
    registrationNumber: `RENEWAL-REG-${tag}`,
  });

  const ownerAgent = request.agent(app);
  const officerAgent = request.agent(app);
  let otherRecord = null;
  let duplicateRecord = null;
  const createdRecordIds = [];
  const directNumbers = ['BF-2026-930100001', 'BF-2026-930100003', 'BF-2026-930100004'];

  try {
    await ownerAgent
      .post('/api/auth/login')
      .send({ email: owner.email, password: 'Owner@12345' })
      .expect(200);
    await officerAgent
      .post('/api/auth/login')
      .send({ email: officer.email, password: 'Officer@12345' })
      .expect(200);

    // First-time approval creates a new compliance record.
    const firstNumber = directNumbers[0];
    const firstApplication = await Application.create({
      applicationNumber: firstNumber,
      business: business._id,
      submittedBy: owner._id,
      approval: approvalA._id,
      approvalName: approvalA.approvalName,
      department: department._id,
      assignedOfficer: officer._id,
      status: 'Submitted',
      submittedAt: new Date(),
      applicationDetails: {
        applicant: { fullName: owner.name, email: owner.email, phone: '+91 9000000001' },
        formValues: { applicationPurpose: approvalPurpose },
        complianceRecordId: '',
      },
    });

    const firstApproval = await officerAgent
      .patch(`/api/officer/applications/${firstNumber}/status`)
      .send({ status: 'Approved', reason: 'First approval.' })
      .expect(200);
    assert.equal(firstApproval.body.application.status, 'approved');
    const originalRecordId = firstApproval.body.application.complianceRecordId;
    assert.ok(originalRecordId);

    let matchingRecords = await ComplianceRecord.find({ business: business._id, approval: approvalA._id });
    assert.equal(matchingRecords.length, 1, 'first-time approval must create exactly one compliance record');
    const originalRecord = matchingRecords[0];
    assert.equal(originalRecord._id.toString(), originalRecordId);
    const originalIssueDate = dateOnly(originalRecord.issueDate);
    const originalExpiryDate = dateOnly(originalRecord.expiryDate);
    createdRecordIds.push(originalRecord._id.toString());

    // Reprocessing the same first approval is idempotent.
    await createComplianceForApprovedApplication(await Application.findById(firstApplication._id), officer);
    matchingRecords = await ComplianceRecord.find({ business: business._id, approval: approvalA._id });
    assert.equal(matchingRecords.length, 1);
    assert.equal(dateOnly(matchingRecords[0].expiryDate), originalExpiryDate);
    assert.equal(matchingRecords[0].history.length, 1);

    // Explicitly linked renewal approval extends the original record.
    const renewalDraft = await ownerAgent
      .post('/api/applications')
      .send({
        businessId: business._id.toString(),
        approvalId: approvalA._id.toString(),
        complianceRecordId: originalRecordId,
        applicant: { fullName: owner.name, email: owner.email, phone: '+91 9000000001' },
        formValues: { applicationPurpose: RENEWAL_PURPOSE, operationalNotes: 'Explicitly linked renewal.' },
      })
      .expect(201);
    assert.equal(renewalDraft.body.application.complianceRecordId, originalRecordId);
    const renewalMongoId = renewalDraft.body.application.applicationId;
    const renewalNumber = renewalDraft.body.application.applicationNumber;
    await Application.findByIdAndUpdate(renewalMongoId, {
      status: 'Submitted',
      submittedAt: new Date(),
      assignedOfficer: officer._id,
    });

    const expectedFirstRenewalExpiry = addYearToDateOnly(originalExpiryDate);
    const firstRenewalApproval = await officerAgent
      .patch(`/api/officer/applications/${renewalNumber}/status`)
      .send({ status: 'Approved', reason: 'Renewal verified.' })
      .expect(200);
    assert.equal(firstRenewalApproval.body.application.complianceRecordId, originalRecordId);

    matchingRecords = await ComplianceRecord.find({ business: business._id, approval: approvalA._id });
    assert.equal(matchingRecords.length, 1, 'renewal approval must not create a duplicate compliance record');
    const renewedRecord = matchingRecords[0];
    assert.equal(renewedRecord._id.toString(), originalRecordId);
    assert.equal(dateOnly(renewedRecord.issueDate), originalIssueDate);
    assert.equal(dateOnly(renewedRecord.expiryDate), expectedFirstRenewalExpiry);
    assert.equal(renewedRecord.history.length, 2);
    const firstRenewalEntry = renewedRecord.history.find((entry) => entry.applicationId === renewalMongoId);
    assert.ok(firstRenewalEntry, 'renewal history entry missing');
    assert.equal(firstRenewalEntry.applicationNumber, renewalNumber);
    assert.equal(firstRenewalEntry.previousExpiryDate, originalExpiryDate);
    assert.equal(firstRenewalEntry.newExpiryDate, expectedFirstRenewalExpiry);

    // Repeated approval processing must not extend the expiry again.
    await officerAgent
      .patch(`/api/officer/applications/${renewalNumber}/status`)
      .send({ status: 'Approved', reason: 'Repeat approval.' })
      .expect(400);
    await createComplianceForApprovedApplication(await Application.findById(renewalMongoId), officer);
    matchingRecords = await ComplianceRecord.find({ business: business._id, approval: approvalA._id });
    assert.equal(matchingRecords.length, 1);
    assert.equal(dateOnly(matchingRecords[0].expiryDate), expectedFirstRenewalExpiry);
    assert.equal(matchingRecords[0].history.length, 2);

    // Legacy renewal without an explicit link resolves the unique matching record safely.
    const unlinkedDraft = await ownerAgent
      .post('/api/applications')
      .send({
        businessId: business._id.toString(),
        approvalId: approvalA._id.toString(),
        applicant: { fullName: owner.name, email: owner.email, phone: '+91 9000000001' },
        formValues: { applicationPurpose: RENEWAL_PURPOSE, operationalNotes: 'Renewal without explicit reference.' },
      })
      .expect(201);
    assert.equal(unlinkedDraft.body.application.complianceRecordId, '');
    const unlinkedMongoId = unlinkedDraft.body.application.applicationId;
    const unlinkedNumber = unlinkedDraft.body.application.applicationNumber;
    await Application.findByIdAndUpdate(unlinkedMongoId, {
      status: 'Submitted',
      submittedAt: new Date(),
      assignedOfficer: officer._id,
    });

    const expectedSecondRenewalExpiry = addYearToDateOnly(expectedFirstRenewalExpiry);
    const unlinkedApproval = await officerAgent
      .patch(`/api/officer/applications/${unlinkedNumber}/status`)
      .send({ status: 'Approved', reason: 'Legacy renewal approved.' })
      .expect(200);
    assert.equal(unlinkedApproval.body.application.complianceRecordId, originalRecordId);
    matchingRecords = await ComplianceRecord.find({ business: business._id, approval: approvalA._id });
    assert.equal(matchingRecords.length, 1);
    assert.equal(dateOnly(matchingRecords[0].issueDate), originalIssueDate);
    assert.equal(dateOnly(matchingRecords[0].expiryDate), expectedSecondRenewalExpiry);
    assert.equal(matchingRecords[0].history.length, 3);
    assert.ok(matchingRecords[0].history.some((entry) => (
      entry.applicationId === unlinkedMongoId
      && entry.applicationNumber === unlinkedNumber
      && entry.previousExpiryDate === expectedFirstRenewalExpiry
      && entry.newExpiryDate === expectedSecondRenewalExpiry
    )));
    const linkedAfterFallback = await Application.findById(unlinkedMongoId);
    assert.equal(linkedAfterFallback.complianceRecord?.toString(), originalRecordId);

    // Invalid renewal references are rejected at creation and never renew an unrelated record.
    otherRecord = await ComplianceRecord.create({
      business: business._id,
      businessName: business.businessName,
      approval: approvalB._id,
      approvalName: approvalB.approvalName,
      issueDate: new Date('2026-01-01T00:00:00.000Z'),
      expiryDate: new Date('2027-01-01T00:00:00.000Z'),
      history: [],
    });
    createdRecordIds.push(otherRecord._id.toString());

    const mismatchCreate = await ownerAgent
      .post('/api/applications')
      .send({
        businessId: business._id.toString(),
        approvalId: approvalA._id.toString(),
        complianceRecordId: otherRecord._id.toString(),
        formValues: { applicationPurpose: RENEWAL_PURPOSE, operationalNotes: 'Invalid approval link.' },
      })
      .expect(400);
    assert.match(mismatchCreate.body.message, /valid compliance record/i);

    const missingCreate = await ownerAgent
      .post('/api/applications')
      .send({
        businessId: business._id.toString(),
        approvalId: approvalA._id.toString(),
        complianceRecordId: new mongoose.Types.ObjectId().toString(),
        formValues: { applicationPurpose: RENEWAL_PURPOSE, operationalNotes: 'Missing record link.' },
      })
      .expect(400);
    assert.match(missingCreate.body.message, /valid compliance record/i);

    // Editing a renewal draft with an invalid reference is rejected and keeps the existing link.
    const editableDraft = await ownerAgent
      .post('/api/applications')
      .send({
        businessId: business._id.toString(),
        approvalId: approvalA._id.toString(),
        complianceRecordId: originalRecordId,
        formValues: { applicationPurpose: RENEWAL_PURPOSE, operationalNotes: 'Editable renewal draft.' },
      })
      .expect(201);
    const editableMongoId = editableDraft.body.application.applicationId;
    await ownerAgent
      .put(`/api/applications/${editableMongoId}`)
      .send({ complianceRecordId: otherRecord._id.toString(), formValues: { applicationPurpose: RENEWAL_PURPOSE } })
      .expect(400);
    const editableStored = await Application.findById(editableMongoId);
    assert.equal(editableStored.complianceRecord?.toString(), originalRecordId);

    // Ambiguous renewal without a link must fail safely before changing status or records.
    duplicateRecord = await ComplianceRecord.create({
      business: business._id,
      businessName: business.businessName,
      approval: approvalA._id,
      approvalName: approvalA.approvalName,
      issueDate: new Date('2026-12-24T00:00:00.000Z'),
      expiryDate: new Date('2027-12-24T00:00:00.000Z'),
      history: [],
    });
    createdRecordIds.push(duplicateRecord._id.toString());

    const ambiguousNumber = directNumbers[1];
    const ambiguousApplication = await Application.create({
      applicationNumber: ambiguousNumber,
      business: business._id,
      submittedBy: owner._id,
      approval: approvalA._id,
      approvalName: approvalA.approvalName,
      department: department._id,
      assignedOfficer: officer._id,
      status: 'Submitted',
      submittedAt: new Date(),
      applicationDetails: {
        applicant: { fullName: owner.name, email: owner.email, phone: '+91 9000000001' },
        formValues: { applicationPurpose: RENEWAL_PURPOSE },
        complianceRecordId: '',
      },
    });
    const ambiguousApproval = await officerAgent
      .patch(`/api/officer/applications/${ambiguousNumber}/status`)
      .send({ status: 'Approved', reason: 'Ambiguous renewal.' })
      .expect(409);
    assert.match(ambiguousApproval.body.message, /Multiple compliance records|renewed automatically/i);
    assert.equal((await Application.findById(ambiguousApplication._id)).status, 'Submitted');
    matchingRecords = await ComplianceRecord.find({ business: business._id, approval: approvalA._id });
    assert.equal(matchingRecords.length, 2, 'ambiguous renewal must not create another compliance record');
    const originalAfterAmbiguous = matchingRecords.find((record) => record._id.toString() === originalRecordId);
    assert.equal(dateOnly(originalAfterAmbiguous.expiryDate), expectedSecondRenewalExpiry);
    assert.equal(originalAfterAmbiguous.history.length, 3);

    await ComplianceRecord.deleteOne({ _id: duplicateRecord._id });
    createdRecordIds.splice(createdRecordIds.indexOf(duplicateRecord._id.toString()), 1);
    duplicateRecord = null;

    // A renewal pointing at an unrelated record must not renew it or create a duplicate.
    const badDirectNumber = directNumbers[2];
    const badDirectApplication = await Application.create({
      applicationNumber: badDirectNumber,
      business: business._id,
      submittedBy: owner._id,
      approval: approvalA._id,
      approvalName: approvalA.approvalName,
      department: department._id,
      assignedOfficer: officer._id,
      complianceRecord: otherRecord._id,
      status: 'Submitted',
      submittedAt: new Date(),
      applicationDetails: {
        applicant: { fullName: owner.name, email: owner.email, phone: '+91 9000000001' },
        formValues: { applicationPurpose: RENEWAL_PURPOSE },
        complianceRecordId: otherRecord._id.toString(),
      },
    });
    const badDirectApproval = await officerAgent
      .patch(`/api/officer/applications/${badDirectNumber}/status`)
      .send({ status: 'Approved', reason: 'Unrelated reference.' })
      .expect(409);
    assert.match(badDirectApproval.body.message, /not linked to a valid compliance record/i);
    assert.equal((await Application.findById(badDirectApplication._id)).status, 'Submitted');
    const unrelatedAfter = await ComplianceRecord.findById(otherRecord._id);
    assert.equal(dateOnly(unrelatedAfter.expiryDate), '2027-01-01');
    assert.equal(unrelatedAfter.history.length, 0);
    matchingRecords = await ComplianceRecord.find({ business: business._id, approval: approvalA._id });
    assert.equal(matchingRecords.length, 1);
  } finally {
    const applicationDocIds = (await Application.find({ business: business._id }).select('_id')).map((doc) => doc._id);
    await Notification.deleteMany({ relatedApplication: { $in: applicationDocIds } });
    await Application.deleteMany({ business: business._id });
    if (duplicateRecord) await ComplianceRecord.deleteOne({ _id: duplicateRecord._id });
    if (otherRecord) await ComplianceRecord.deleteOne({ _id: otherRecord._id });
    await ComplianceRecord.deleteMany({ _id: { $in: createdRecordIds.filter((id) => mongoose.Types.ObjectId.isValid(id)) } });
    await Business.deleteMany({ _id: business._id });
    await ApprovalCatalogue.deleteMany({ _id: { $in: [approvalA._id, approvalB._id] } });
    await Department.deleteMany({ _id: department._id });
    await User.deleteMany({ _id: { $in: [owner._id, officer._id] } });
  }
});

test('explicitly linked renewal extends the chosen record when multiple compliance records exist', async () => {
  const { default: Business } = await import('../models/Business.js');
  const { default: Department } = await import('../models/Department.js');
  const { default: ApprovalCatalogue } = await import('../models/ApprovalCatalogue.js');
  const { default: ComplianceRecord } = await import('../models/ComplianceRecord.js');
  const tag = `${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}`;
  const dateOnly = (value) => (value ? new Date(value).toISOString().slice(0, 10) : '');

  const department = await Department.create({
    departmentName: `Multi Record Department ${tag}`,
    description: 'Multi-record renewal regression fixture department.',
    status: 'active',
  });
  const approval = await ApprovalCatalogue.create({
    approvalName: `Multi Record Approval ${tag}`,
    department: department._id,
    businessCategory: ['Retail/Shops'],
    requiredDocuments: ['Fixture document (demo)'],
    status: 'potential',
  });
  const owner = await User.create({
    name: `Multi Record Owner ${tag}`,
    email: `multi.record.owner.${tag}@test.local`,
    password: 'Owner@12345',
    role: 'business',
    accountStatus: 'active',
  });
  const officer = await User.create({
    name: `Multi Record Officer ${tag}`,
    email: `multi.record.officer.${tag}@test.local`,
    password: 'Officer@12345',
    role: 'officer',
    department: department._id,
    accountStatus: 'active',
  });
  const business = await Business.create({
    owner: owner._id,
    businessName: `Multi Record Business ${tag}`,
    category: 'Retail/Shops',
    businessType: 'Partnership',
    address: '105 Multi Record Street',
    district: 'Pune',
    city: 'Pune',
    state: 'Maharashtra',
    pincode: '411001',
    registrationNumber: `MULTI-REG-${tag}`,
  });

  const ownerAgent = request.agent(app);
  const officerAgent = request.agent(app);
  const createdRecordIds = [];
  const applicationNumbers = ['BF-2026-940100001', 'BF-2026-940100002', 'BF-2026-940100003'];

  try {
    await ownerAgent
      .post('/api/auth/login')
      .send({ email: owner.email, password: 'Owner@12345' })
      .expect(200);
    await officerAgent
      .post('/api/auth/login')
      .send({ email: officer.email, password: 'Officer@12345' })
      .expect(200);

    // First-time approval creates the initial record.
    const firstApplication = await Application.create({
      applicationNumber: applicationNumbers[0],
      business: business._id,
      submittedBy: owner._id,
      approval: approval._id,
      approvalName: approval.approvalName,
      department: department._id,
      assignedOfficer: officer._id,
      status: 'Submitted',
      submittedAt: new Date(),
      applicationDetails: {
        applicant: { fullName: owner.name, email: owner.email, phone: '+91 9000000002' },
        formValues: { applicationPurpose: 'New approval / registration' },
        complianceRecordId: '',
      },
    });
    const firstApproval = await officerAgent
      .patch(`/api/officer/applications/${firstApplication.applicationNumber}/status`)
      .send({ status: 'Approved', reason: 'First approval.' })
      .expect(200);
    const recordAId = firstApproval.body.application.complianceRecordId;
    assert.ok(recordAId);
    createdRecordIds.push(recordAId);

    // A separate application creates a separate compliance obligation.
    const secondApplication = await Application.create({
      applicationNumber: applicationNumbers[1],
      business: business._id,
      submittedBy: owner._id,
      approval: approval._id,
      approvalName: approval.approvalName,
      department: department._id,
      assignedOfficer: officer._id,
      status: 'Submitted',
      submittedAt: new Date(),
      applicationDetails: {
        applicant: { fullName: owner.name, email: owner.email, phone: '+91 9000000002' },
        formValues: { applicationPurpose: 'New approval / registration' },
        complianceRecordId: '',
      },
    });
    const secondApproval = await officerAgent
      .patch(`/api/officer/applications/${secondApplication.applicationNumber}/status`)
      .send({ status: 'Approved', reason: 'Second first-time approval.' })
      .expect(200);
    assert.equal(secondApproval.body.application.status, 'approved');
    const secondApplicationAfter = await Application.findById(secondApplication._id);
    const recordBId = secondApplicationAfter.complianceRecord.toString();
    createdRecordIds.push(recordBId);
    assert.notEqual(recordBId, recordAId);
    assert.equal(await ComplianceRecord.countDocuments({ business: business._id, approval: approval._id }), 2);

    const recordABefore = await ComplianceRecord.findById(recordAId);
    const recordBBefore = await ComplianceRecord.findById(recordBId);
    const expectedExpiry = addYearToDateOnly(dateOnly(recordBBefore.expiryDate));

    // Renew Now explicitly links the renewal to record B, not the older record A.
    const renewalDraft = await ownerAgent
      .post('/api/applications')
      .send({
        businessId: business._id.toString(),
        approvalId: approval._id.toString(),
        complianceRecordId: recordBId,
        applicant: { fullName: owner.name, email: owner.email, phone: '+91 9000000002' },
        formValues: { applicationPurpose: RENEWAL_PURPOSE, operationalNotes: 'Explicit link to the newer record.' },
      })
      .expect(201);
    assert.equal(renewalDraft.body.application.complianceRecordId, recordBId);
    const renewalMongoId = renewalDraft.body.application.applicationId;
    const renewalNumber = renewalDraft.body.application.applicationNumber;
    await Application.findByIdAndUpdate(renewalMongoId, {
      status: 'Submitted',
      submittedAt: new Date(),
      assignedOfficer: officer._id,
    });

    const renewalApproval = await officerAgent
      .patch(`/api/officer/applications/${renewalNumber}/status`)
      .send({ status: 'Approved', reason: 'Renewal verified.' })
      .expect(200);
    assert.equal(renewalApproval.body.application.complianceRecordId, recordBId);

    const recordsAfterRenewal = await ComplianceRecord.find({ business: business._id, approval: approval._id });
    assert.equal(recordsAfterRenewal.length, 2, 'renewal must not create a third compliance record');
    const recordAAfter = await ComplianceRecord.findById(recordAId);
    const recordBAfter = await ComplianceRecord.findById(recordBId);
    assert.equal(dateOnly(recordAAfter.expiryDate), dateOnly(recordABefore.expiryDate));
    assert.equal(recordAAfter.history.length, recordABefore.history.length);
    assert.equal(recordBAfter._id.toString(), recordBId);
    assert.equal(dateOnly(recordBAfter.issueDate), dateOnly(recordBBefore.issueDate));
    assert.equal(dateOnly(recordBAfter.expiryDate), expectedExpiry);
    assert.equal(recordBAfter.history.length, recordBBefore.history.length + 1);
    const renewalEntry = recordBAfter.history.find((entry) => entry.applicationId === renewalMongoId);
    assert.ok(renewalEntry, 'renewal history entry missing');
    assert.equal(renewalEntry.applicationNumber, renewalNumber);
    assert.equal(renewalEntry.previousExpiryDate, dateOnly(recordBBefore.expiryDate));
    assert.equal(renewalEntry.newExpiryDate, expectedExpiry);

    // Reprocessing the same approval event must not extend the expiry again.
    await createComplianceForApprovedApplication(await Application.findById(renewalMongoId), officer);
    const recordBAfterRepeat = await ComplianceRecord.findById(recordBId);
    assert.equal(dateOnly(recordBAfterRepeat.expiryDate), expectedExpiry);
    assert.equal(recordBAfterRepeat.history.length, recordBBefore.history.length + 1);

    // An unlinked renewal with multiple matching records must fail safely.
    const ambiguousApplication = await Application.create({
      applicationNumber: applicationNumbers[2],
      business: business._id,
      submittedBy: owner._id,
      approval: approval._id,
      approvalName: approval.approvalName,
      department: department._id,
      assignedOfficer: officer._id,
      status: 'Submitted',
      submittedAt: new Date(),
      applicationDetails: {
        applicant: { fullName: owner.name, email: owner.email, phone: '+91 9000000002' },
        formValues: { applicationPurpose: RENEWAL_PURPOSE },
        complianceRecordId: '',
      },
    });
    const ambiguousApproval = await officerAgent
      .patch(`/api/officer/applications/${ambiguousApplication.applicationNumber}/status`)
      .send({ status: 'Approved', reason: 'Ambiguous renewal.' })
      .expect(409);
    assert.match(ambiguousApproval.body.message, /Multiple compliance records|renewed automatically/i);
    assert.equal((await Application.findById(ambiguousApplication._id)).status, 'Submitted');
    const recordsAfterAmbiguous = await ComplianceRecord.find({ business: business._id, approval: approval._id });
    assert.equal(recordsAfterAmbiguous.length, 2);
  } finally {
    const applicationDocIds = (await Application.find({ business: business._id }).select('_id')).map((doc) => doc._id);
    await Notification.deleteMany({ relatedApplication: { $in: applicationDocIds } });
    await Application.deleteMany({ business: business._id });
    await ComplianceRecord.deleteMany({ _id: { $in: createdRecordIds.filter((id) => mongoose.Types.ObjectId.isValid(id)) } });
    await Business.deleteMany({ _id: business._id });
    await ApprovalCatalogue.deleteMany({ _id: approval._id });
    await Department.deleteMany({ _id: department._id });
    await User.deleteMany({ _id: { $in: [owner._id, officer._id] } });
  }
});

test('internal officer notes access policy: officers, read-only admin and business owner isolation', async () => {
  const { default: Business } = await import('../models/Business.js');
  const { default: Department } = await import('../models/Department.js');
  const { default: ApprovalCatalogue } = await import('../models/ApprovalCatalogue.js');
  const tag = `${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}`;

  const assignedDepartment = await Department.create({
    departmentName: `Internal Notes Dept A ${tag}`,
    description: 'Fixture department for internal notes policy tests.',
    status: 'active',
  });
  const otherDepartment = await Department.create({
    departmentName: `Internal Notes Dept B ${tag}`,
    description: 'Second fixture department for internal notes policy tests.',
    status: 'active',
  });
  const approval = await ApprovalCatalogue.create({
    approvalName: `Internal Notes Approval ${tag}`,
    department: assignedDepartment._id,
    businessCategory: ['Retail/Shops'],
    requiredDocuments: ['Fixture document (demo)'],
    status: 'potential',
  });
  const owner = await User.create({
    name: `Notes Owner ${tag}`,
    email: `notes.owner.${tag}@test.local`,
    password: 'Owner@12345',
    role: 'business',
    accountStatus: 'active',
  });
  const assignedOfficer = await User.create({
    name: `Notes Assigned Officer ${tag}`,
    email: `notes.officer.assigned.${tag}@test.local`,
    password: 'Officer@12345',
    role: 'officer',
    department: assignedDepartment._id,
    accountStatus: 'active',
  });
  const otherOfficer = await User.create({
    name: `Notes Other Officer ${tag}`,
    email: `notes.officer.other.${tag}@test.local`,
    password: 'Officer@12345',
    role: 'officer',
    department: otherDepartment._id,
    accountStatus: 'active',
  });
  const admin = await User.create({
    name: `Notes Admin ${tag}`,
    email: `notes.admin.${tag}@test.local`,
    password: 'Admin@12345',
    role: 'admin',
    accountStatus: 'active',
  });
  const business = await Business.create({
    owner: owner._id,
    businessName: `Notes Business ${tag}`,
    category: 'Retail/Shops',
    businessType: 'Partnership',
    address: `101 Notes Street ${tag}`,
    district: 'Pune',
    city: 'Pune',
    state: 'Maharashtra',
    pincode: '411001',
    registrationNumber: `NOTES-REG-${tag}`,
  });
  const application = await Application.create({
    applicationNumber: `BF-NOTES-${tag.toUpperCase()}`,
    business: business._id,
    submittedBy: owner._id,
    approval: approval._id,
    approvalName: approval.approvalName,
    department: assignedDepartment._id,
    assignedOfficer: assignedOfficer._id,
    status: 'Submitted',
    submittedAt: new Date(),
    applicationDetails: {
      applicant: { fullName: owner.name, email: owner.email, phone: '+91 9000000003' },
      formValues: { applicationPurpose: 'New approval / registration' },
      complianceRecordId: '',
    },
  });

  const assignedAgent = request.agent(app);
  const otherAgent = request.agent(app);
  const ownerAgent = request.agent(app);
  const adminAgent = request.agent(app);

  try {
    await assignedAgent
      .post('/api/auth/login')
      .send({ email: assignedOfficer.email, password: 'Officer@12345' })
      .expect(200);
    await otherAgent
      .post('/api/auth/login')
      .send({ email: otherOfficer.email, password: 'Officer@12345' })
      .expect(200);
    await ownerAgent
      .post('/api/auth/login')
      .send({ email: owner.email, password: 'Owner@12345' })
      .expect(200);
    await adminAgent
      .post('/api/auth/login')
      .send({ email: admin.email, password: 'Admin@12345' })
      .expect(200);

    // 1 & 2. Assigned officer can create and view internal notes.
    const assignedNote = `ASSIGNED_OFFICER_PRIVATE_NOTE_${tag}`;
    const created = await assignedAgent
      .post(`/api/officer/applications/${application._id}/notes`)
      .send({ text: assignedNote })
      .expect(201);
    assert.equal(created.body.application.officerNotes.some((note) => note.text === assignedNote), true);

    const officerView = await assignedAgent
      .get(`/api/officer/applications/${application._id}`)
      .expect(200);
    assert.equal(officerView.body.application.officerNotes.some((note) => note.text === assignedNote), true);

    const afterAssignedCreate = await Application.findById(application._id);
    assert.equal(afterAssignedCreate.officerNotes.length, 1);
    assert.equal(afterAssignedCreate.officerNotes[0].officerName, assignedOfficer.name);
    assert.equal(afterAssignedCreate.officerNotes[0].officer.toString(), assignedOfficer._id.toString());

    // 3. Another officer (from another department) cannot view or create notes.
    await otherAgent.get(`/api/officer/applications/${application._id}`).expect(403);
    await otherAgent.get(`/api/applications/${application._id}`).expect(403);
    await otherAgent
      .post(`/api/officer/applications/${application._id}/notes`)
      .send({ text: `OTHER_OFFICER_FORBIDDEN_${tag}` })
      .expect(403);
    const afterOtherAttempt = await Application.findById(application._id);
    assert.equal(afterOtherAttempt.officerNotes.length, 1);
    assert.equal(afterOtherAttempt.officerNotes[0].text, assignedNote);
    assert.ok(!JSON.stringify(afterOtherAttempt.officerNotes).includes('OTHER_OFFICER_FORBIDDEN'));

    // 4. Business owner cannot view or create internal notes.
    await ownerAgent.get(`/api/officer/applications/${application._id}`).expect(403);
    await ownerAgent.get(`/api/admin/applications/${application._id}`).expect(403);
    await ownerAgent
      .post(`/api/officer/applications/${application._id}/notes`)
      .send({ text: `OWNER_FORBIDDEN_${tag}` })
      .expect(403);
    const afterOwnerAttempt = await Application.findById(application._id);
    assert.equal(afterOwnerAttempt.officerNotes.length, 1);

    // 9. Internal notes never appear in Business Owner application API responses.
    const ownerView = await ownerAgent
      .get(`/api/applications/${application._id}`)
      .expect(200);
    assert.equal('officerNotes' in ownerView.body.application, false);
    assert.equal('officerActivity' in ownerView.body.application, false);
    assert.equal(JSON.stringify(ownerView.body).includes(assignedNote), false);

    const ownerList = await ownerAgent.get('/api/applications').expect(200);
    const ownerListed = ownerList.body.applications.find(
      (item) => item.applicationId === application._id.toString(),
    );
    assert.ok(ownerListed);
    assert.equal('officerNotes' in ownerListed, false);
    assert.equal('officerActivity' in ownerListed, false);
    assert.equal(JSON.stringify(ownerList.body).includes(assignedNote), false);

    // 6. Admin can retrieve internal notes, with officer name, department and timestamp.
    const adminView = await adminAgent
      .get(`/api/admin/applications/${application._id}`)
      .expect(200);
    const adminSerializedApplication = adminView.body.application;
    const adminNote = adminSerializedApplication.officerNotes.find((note) => note.text === assignedNote);
    assert.ok(adminNote);
    assert.equal(adminNote.officerName, assignedOfficer.name);
    assert.equal(adminNote.department, assignedDepartment.departmentName);
    assert.ok(adminNote.at);
    assert.equal(Number.isNaN(Date.parse(adminNote.at)), false);

    // 7. Admin cannot create internal notes (nor add one through status updates).
    await adminAgent
      .post(`/api/officer/applications/${application._id}/notes`)
      .send({ text: `ADMIN_FORBIDDEN_CREATE_${tag}` })
      .expect(403);
    await adminAgent
      .patch(`/api/officer/applications/${application._id}/status`)
      .send({ status: 'Under Review', internalNote: `ADMIN_FORBIDDEN_STATUS_${tag}` })
      .expect(403);

    // 8. Admin cannot edit or delete internal notes.
    await adminAgent
      .patch(`/api/admin/applications/${application._id}/notes`)
      .send({ text: `ADMIN_FORBIDDEN_EDIT_${tag}` })
      .expect(404);
    await adminAgent
      .delete(`/api/admin/applications/${application._id}/notes`)
      .expect(404);
    await adminAgent
      .patch(`/api/officer/applications/${application._id}/notes`)
      .send({ text: `ADMIN_FORBIDDEN_EDIT_${tag}` })
      .expect(403);
    await adminAgent
      .delete(`/api/officer/applications/${application._id}/notes`)
      .expect(403);

    const afterAdminAttempts = await Application.findById(application._id);
    assert.equal(afterAdminAttempts.status, 'Submitted');
    assert.equal(afterAdminAttempts.officerNotes.length, 1);
    assert.equal(afterAdminAttempts.officerNotes[0].text, assignedNote);

    // Administrative access to internal notes is audited without note content.
    const audit = await adminAgent.get('/api/admin/audit-logs').expect(200);
    const noteViewLog = audit.body.logs.find(
      (log) => log.action === 'Internal notes viewed' && log.targetId === application._id.toString(),
    );
    assert.ok(noteViewLog);
    assert.equal(JSON.stringify(noteViewLog).includes(assignedNote), false);

    // 10. Public remarks and application history remain separate from internal notes.
    const ownerRemark = `OWNER_VISIBLE_REMARK_${tag}`;
    const internalFollowUp = `INTERNAL_FOLLOW_UP_${tag}`;
    await assignedAgent
      .patch(`/api/officer/applications/${application._id}/status`)
      .send({ status: 'Under Review', reason: ownerRemark, internalNote: internalFollowUp })
      .expect(200);

    const adminAfterStatus = await adminAgent
      .get(`/api/admin/applications/${application._id}`)
      .expect(200);
    const adminAfter = adminAfterStatus.body.application;
    assert.equal(adminAfter.officerNotes.length, 2);
    assert.ok(adminAfter.officerNotes.some((note) => note.text === assignedNote));
    assert.ok(adminAfter.officerNotes.some((note) => note.text === internalFollowUp));
    assert.equal(JSON.stringify(adminAfter.officerRemarks).includes(internalFollowUp), false);
    assert.equal(JSON.stringify(adminAfter.statusHistory).includes(internalFollowUp), false);
    assert.equal(JSON.stringify(adminAfter.timeline).includes(internalFollowUp), false);

    const ownerAfterStatus = await ownerAgent
      .get(`/api/applications/${application._id}`)
      .expect(200);
    assert.equal('officerNotes' in ownerAfterStatus.body.application, false);
    assert.equal('officerActivity' in ownerAfterStatus.body.application, false);
    assert.equal(JSON.stringify(ownerAfterStatus.body).includes(internalFollowUp), false);
    assert.ok(ownerAfterStatus.body.application.officerRemarks.some((remark) => remark.text.includes(ownerRemark)));
    assert.ok(ownerAfterStatus.body.application.statusHistory.some((event) => (event.note || '').includes(ownerRemark)));
  } finally {
    await Notification.deleteMany({ relatedApplication: application._id });
    await AuditLog.deleteMany({ targetId: application._id.toString() });
    await Application.deleteOne({ _id: application._id });
    await Business.deleteOne({ _id: business._id });
    await ApprovalCatalogue.deleteOne({ _id: approval._id });
    await Department.deleteMany({ _id: { $in: [assignedDepartment._id, otherDepartment._id] } });
    await User.deleteMany({
      _id: { $in: [owner._id, assignedOfficer._id, otherOfficer._id, admin._id] },
    });
  }
});

test('admin account protection: self, other admins, admin roles and last active admin', async () => {
  const tag = `${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}`;
  const adminA = await User.create({
    name: `Protection Admin A ${tag}`,
    email: `protection.admin.a.${tag}@test.local`,
    password: 'Admin@12345',
    role: 'admin',
    accountStatus: 'active',
  });
  const adminB = await User.create({
    name: `Protection Admin B ${tag}`,
    email: `protection.admin.b.${tag}@test.local`,
    password: 'Admin@12345',
    role: 'admin',
    accountStatus: 'active',
  });
  const officer = await User.create({
    name: `Protection Officer ${tag}`,
    email: `protection.officer.${tag}@test.local`,
    password: 'Officer@12345',
    role: 'officer',
    department: state.department.id,
    accountStatus: 'active',
  });
  const otherActiveAdminIds = (await User.find({
    role: 'admin',
    accountStatus: 'active',
    _id: { $nin: [adminA._id, adminB._id] },
  }).select('_id')).map((user) => user._id);

  const adminAgent = request.agent(app);

  try {
    await adminAgent
      .post('/api/auth/login')
      .send({ email: adminA.email, password: 'Admin@12345' })
      .expect(200);

    // Rule 1: an Admin cannot deactivate their own account (both update routes).
    const selfStatus = await adminAgent
      .patch(`/api/admin/users/${adminA._id}/status`)
      .send({ status: 'inactive' })
      .expect(400);
    assert.match(selfStatus.body.message, /cannot deactivate your own account/i);
    const selfGeneric = await adminAgent
      .patch(`/api/admin/users/${adminA._id}`)
      .send({ accountStatus: 'inactive' })
      .expect(400);
    assert.match(selfGeneric.body.message, /cannot deactivate your own account/i);
    assert.equal((await User.findById(adminA._id)).accountStatus, 'active');

    // Rule 2: an Admin cannot deactivate another Administrator (both update routes).
    const otherStatus = await adminAgent
      .patch(`/api/admin/users/${adminB._id}/status`)
      .send({ status: 'inactive' })
      .expect(400);
    assert.match(otherStatus.body.message, /Administrator accounts cannot be deactivated/i);
    const otherGeneric = await adminAgent
      .patch(`/api/admin/users/${adminB._id}`)
      .send({ status: 'inactive' })
      .expect(400);
    assert.match(otherGeneric.body.message, /Administrator accounts cannot be deactivated/i);
    assert.equal((await User.findById(adminB._id)).accountStatus, 'active');

    // Rule 3: an Admin cannot change another Administrator's role.
    const roleGeneric = await adminAgent
      .patch(`/api/admin/users/${adminB._id}`)
      .send({ role: 'officer' })
      .expect(400);
    assert.match(roleGeneric.body.message, /Administrator roles cannot be changed/i);
    const roleStatusRoute = await adminAgent
      .patch(`/api/admin/users/${adminB._id}/status`)
      .send({ role: 'business', status: 'active' })
      .expect(400);
    assert.match(roleStatusRoute.body.message, /Administrator roles cannot be changed/i);
    const adminBAfterRole = await User.findById(adminB._id);
    assert.equal(adminBAfterRole.role, 'admin');
    assert.equal(adminBAfterRole.accountStatus, 'active');

    // Rule 4: the last active Administrator cannot be deactivated, even by itself.
    await User.updateMany(
      { _id: { $in: [...otherActiveAdminIds, adminB._id] } },
      { $set: { accountStatus: 'inactive' } },
    );
    const lastAdminStatus = await adminAgent
      .patch(`/api/admin/users/${adminA._id}/status`)
      .send({ status: 'inactive' })
      .expect(400);
    assert.match(lastAdminStatus.body.message, /last active administrator/i);
    const lastAdminGeneric = await adminAgent
      .patch(`/api/admin/users/${adminA._id}`)
      .send({ accountStatus: 'inactive' })
      .expect(400);
    assert.match(lastAdminGeneric.body.message, /last active administrator/i);
    assert.equal((await User.findById(adminA._id)).accountStatus, 'active');
    await User.updateMany(
      { _id: { $in: [...otherActiveAdminIds, adminB._id] } },
      { $set: { accountStatus: 'active' } },
    );

    // Existing non-admin management continues to work.
    const deactivatedOfficer = await adminAgent
      .patch(`/api/admin/users/${officer._id}/status`)
      .send({ status: 'inactive' })
      .expect(200);
    assert.equal(deactivatedOfficer.body.user.status, 'inactive');
    const reactivatedOfficer = await adminAgent
      .patch(`/api/admin/users/${officer._id}/status`)
      .send({ status: 'active' })
      .expect(200);
    assert.equal(reactivatedOfficer.body.user.status, 'active');
  } finally {
    await User.updateMany(
      { _id: { $in: [...otherActiveAdminIds, adminB._id] } },
      { $set: { accountStatus: 'active' } },
    );
    await User.deleteMany({ _id: { $in: [adminA._id, adminB._id, officer._id] } });
  }
});

test('department deletion protection enforces all references and permits unused departments', async () => {
  const { default: Business } = await import('../models/Business.js');
  const { default: Department } = await import('../models/Department.js');
  const { default: ApprovalCatalogue } = await import('../models/ApprovalCatalogue.js');
  const { default: Setting } = await import('../models/Setting.js');
  const tag = `${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}`;

  const createdUserIds = [];
  const createdDepartmentIds = [];
  const createdApprovalIds = [];
  const createdBusinessIds = [];
  const createdApplicationIds = [];
  let admin = null;
  let workflowId = '';

  try {
    admin = await User.create({
      name: `Department Guard Admin ${tag}`,
      email: `department.guard.admin.${tag}@test.local`,
      password: 'Admin@12345',
      role: 'admin',
      accountStatus: 'active',
    });
    const owner = await User.create({
      name: `Department Guard Owner ${tag}`,
      email: `department.guard.owner.${tag}@test.local`,
      password: 'Owner@12345',
      role: 'business',
      accountStatus: 'active',
    });
    createdUserIds.push(admin._id, owner._id);

    const adminAgent = request.agent(app);
    await adminAgent
      .post('/api/auth/login')
      .send({ email: admin.email, password: 'Admin@12345' })
      .expect(200);

    const deptWithApproval = await Department.create({
      departmentName: `Dept Approval Guard ${tag}`,
      description: 'Department deletion protection fixture.',
      status: 'active',
    });
    createdDepartmentIds.push(deptWithApproval._id);
    const approval = await ApprovalCatalogue.create({
      approvalName: `Dept Approval Ref ${tag}`,
      department: deptWithApproval._id,
      businessCategory: ['Retail/Shops'],
      requiredDocuments: ['Fixture document (demo)'],
      status: 'potential',
    });
    createdApprovalIds.push(approval._id);

    const deptWithApplication = await Department.create({
      departmentName: `Dept Application Guard ${tag}`,
      description: 'Department deletion protection fixture.',
      status: 'active',
    });
    createdDepartmentIds.push(deptWithApplication._id);
    const business = await Business.create({
      owner: owner._id,
      businessName: `Department Guard Business ${tag}`,
      category: 'Retail/Shops',
      businessType: 'Partnership',
      address: `101 Department Guard Street ${tag}`,
      district: 'Pune',
      city: 'Pune',
      state: 'Maharashtra',
      pincode: '411001',
      registrationNumber: `DEPT-GUARD-${tag}`,
    });
    createdBusinessIds.push(business._id);
    const application = await Application.create({
      applicationNumber: `BF-DEPT-${tag.toUpperCase()}`,
      business: business._id,
      submittedBy: owner._id,
      approval: approval._id,
      approvalName: approval.approvalName,
      department: deptWithApplication._id,
      status: 'Submitted',
      submittedAt: new Date(),
      applicationDetails: {
        applicant: { fullName: owner.name, email: owner.email, phone: '+91 9000000004' },
        formValues: {},
      },
    });
    createdApplicationIds.push(application._id);

    const deptWithUser = await Department.create({
      departmentName: `Dept User Guard ${tag}`,
      description: 'Department deletion protection fixture.',
      status: 'active',
    });
    createdDepartmentIds.push(deptWithUser._id);
    const assignedOfficer = await User.create({
      name: `Department Guard Officer ${tag}`,
      email: `department.guard.officer.${tag}@test.local`,
      password: 'Officer@12345',
      role: 'officer',
      department: deptWithUser._id,
      accountStatus: 'active',
    });
    createdUserIds.push(assignedOfficer._id);

    const deptWithStaleOfficers = await Department.create({
      departmentName: `Dept Stale Officer Guard ${tag}`,
      description: 'Department deletion protection fixture.',
      status: 'active',
      assignedOfficers: [new mongoose.Types.ObjectId()],
    });
    createdDepartmentIds.push(deptWithStaleOfficers._id);

    const deptWithWorkflow = await Department.create({
      departmentName: `Dept Workflow Guard ${tag}`,
      description: 'Department deletion protection fixture.',
      status: 'active',
    });
    createdDepartmentIds.push(deptWithWorkflow._id);
    const workflowResponse = await adminAgent
      .post('/api/admin/workflows')
      .send({
        name: `Department Guard Workflow ${tag}`,
        category: 'All categories',
        active: true,
        stages: [{ name: 'Review', department: deptWithWorkflow.departmentName }],
      })
      .expect(201);
    workflowId = workflowResponse.body.workflow.id;

    const unusedDepartment = await Department.create({
      departmentName: `Dept Unused ${tag}`,
      description: 'Department deletion protection fixture.',
      status: 'active',
    });
    createdDepartmentIds.push(unusedDepartment._id);

    const blockedCases = [
      { label: 'approval', department: deptWithApproval },
      { label: 'application', department: deptWithApplication },
      { label: 'assigned user', department: deptWithUser },
      { label: 'stale assignedOfficers', department: deptWithStaleOfficers },
      { label: 'workflow', department: deptWithWorkflow },
    ];

    for (const { label, department } of blockedCases) {
      const response = await adminAgent
        .delete(`/api/admin/departments/${department._id}`)
        .expect(409);
      assert.match(
        response.body.message,
        /cannot be deleted/i,
        `${label} reference should block department deletion`,
      );
      const stillExists = await Department.exists({ _id: department._id });
      assert.ok(stillExists, `${label}-referenced department must remain in the database`);
    }

    const deleted = await adminAgent
      .delete(`/api/admin/departments/${unusedDepartment._id}`)
      .expect(200);
    assert.equal(deleted.body.message, 'Department deleted.');
    assert.equal(await Department.exists({ _id: unusedDepartment._id }), null);
  } finally {
    if (workflowId) {
      const workflowSetting = await Setting.findOne({ key: 'workflows' });
      if (workflowSetting && Array.isArray(workflowSetting.value)) {
        workflowSetting.value = workflowSetting.value.filter((item) => item.id !== workflowId);
        workflowSetting.markModified('value');
        await workflowSetting.save();
      }
    }
    if (admin) {
      await AuditLog.deleteMany({ performedBy: admin._id });
    }
    await Application.deleteMany({ _id: { $in: createdApplicationIds } });
    await Business.deleteMany({ _id: { $in: createdBusinessIds } });
    await ApprovalCatalogue.deleteMany({ _id: { $in: createdApprovalIds } });
    await Department.deleteMany({ _id: { $in: createdDepartmentIds } });
    await User.deleteMany({ _id: { $in: createdUserIds } });
  }
});

test('officer profile department changes keep department assignments consistent', async () => {
  const { default: Business } = await import('../models/Business.js');
  const { default: Department } = await import('../models/Department.js');
  const tag = `${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}`;
  const deptA = await Department.create({
    departmentName: `Profile Sync Dept A ${tag}`,
    status: 'active',
  });
  const deptB = await Department.create({
    departmentName: `Profile Sync Dept B ${tag}`,
    status: 'active',
  });
  const officer = await User.create({
    name: `Profile Sync Officer ${tag}`,
    email: `profile.sync.officer.${tag}@test.local`,
    password: 'Officer@12345',
    role: 'officer',
    department: deptA._id,
    accountStatus: 'active',
  });
  deptA.assignedOfficers = [officer._id];
  await deptA.save();
  const officerAgent = request.agent(app);

  try {
    await officerAgent
      .post('/api/auth/login')
      .send({ email: officer.email, password: 'Officer@12345' })
      .expect(200);

    const moved = await officerAgent
      .put('/api/auth/profile')
      .send({ name: officer.name, department: deptB.departmentName })
      .expect(200);
    assert.equal(moved.body.user.department, deptB.departmentName);

    let freshA = await Department.findById(deptA._id);
    let freshB = await Department.findById(deptB._id);
    assert.equal(freshA.assignedOfficers.map((id) => id.toString()).includes(officer._id.toString()), false);
    assert.equal(freshB.assignedOfficers.map((id) => id.toString()).includes(officer._id.toString()), true);

    // Admin assignment of the same officer to another department also removes the old membership.
    await state.adminAgent
      .put(`/api/admin/departments/${deptA._id}`)
      .send({ officerIds: [officer._id.toString()] })
      .expect(200);
    freshA = await Department.findById(deptA._id);
    freshB = await Department.findById(deptB._id);
    assert.equal(freshA.assignedOfficers.map((id) => id.toString()).includes(officer._id.toString()), true);
    assert.equal(freshB.assignedOfficers.map((id) => id.toString()).includes(officer._id.toString()), false);
    const storedOfficer = await User.findById(officer._id);
    assert.equal(storedOfficer.department.toString(), deptA._id.toString());
  } finally {
    await AuditLog.deleteMany({ $or: [{ performedBy: officer._id }, { performedBy: state.admin._id, targetType: 'Department', targetId: { $in: [deptA._id.toString(), deptB._id.toString()] } }] });
    await User.deleteOne({ _id: officer._id });
    await Department.deleteMany({ _id: { $in: [deptA._id, deptB._id] } });
  }
});

test('department rename updates workflow stage references and keeps deletion protection', async () => {
  const { default: Department } = await import('../models/Department.js');
  const { default: Setting } = await import('../models/Setting.js');
  const tag = `${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}`;
  const department = await Department.create({
    departmentName: `Rename Guard Dept ${tag}`,
    status: 'active',
  });
  let workflowId = '';

  try {
    const created = await state.adminAgent
      .post('/api/admin/workflows')
      .send({
        name: `Rename Guard Workflow ${tag}`,
        category: 'All categories',
        active: true,
        stages: [{ name: 'Review', department: department.departmentName }],
      })
      .expect(201);
    workflowId = created.body.workflow.id;

    const newName = `Renamed Guard Dept ${tag}`;
    await state.adminAgent
      .put(`/api/admin/departments/${department._id}`)
      .send({ departmentName: newName })
      .expect(200);

    const workflows = await state.adminAgent.get('/api/admin/workflows').expect(200);
    const workflow = workflows.body.workflows.find((item) => item.id === workflowId);
    assert.ok(workflow);
    assert.equal(workflow.stages[0].department, newName);

    await state.adminAgent
      .delete(`/api/admin/departments/${department._id}`)
      .expect(409);
  } finally {
    if (workflowId) {
      await state.adminAgent.delete(`/api/admin/workflows/${workflowId}`).catch(() => {});
    }
    await AuditLog.deleteMany({ performedBy: state.admin._id, targetId: { $in: [department._id.toString(), workflowId].filter(Boolean) } });
    await Setting.updateOne({ key: 'workflows' }, { $pull: { value: { id: workflowId } } }).catch(() => {});
    await Department.deleteOne({ _id: department._id });
  }
});

test('workflow validation rejects missing departments, duplicate stages, invalid categories and officers', async () => {
  const { default: Department } = await import('../models/Department.js');
  const { default: Setting } = await import('../models/Setting.js');
  const tag = `${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}`;
  const department = await Department.create({
    departmentName: `Workflow Validation Dept ${tag}`,
    status: 'active',
  });
  const officer = await User.create({
    name: `Workflow Validation Officer ${tag}`,
    email: `workflow.validation.officer.${tag}@test.local`,
    password: 'Officer@12345',
    role: 'officer',
    department: department._id,
    accountStatus: 'active',
  });
  let workflowId = '';

  try {
    const unknownDepartment = await state.adminAgent
      .post('/api/admin/workflows')
      .send({
        name: `Bad Dept Workflow ${tag}`,
        category: 'All categories',
        stages: [{ name: 'Review', department: `Missing Dept ${tag}` }],
      })
      .expect(400);
    assert.match(unknownDepartment.body.message, /does not exist/i);

    const duplicateStages = await state.adminAgent
      .post('/api/admin/workflows')
      .send({
        name: `Duplicate Stage Workflow ${tag}`,
        category: 'All categories',
        stages: [
          { name: 'Review', department: department.departmentName },
          { name: 'review', department: department.departmentName },
        ],
      })
      .expect(400);
    assert.match(duplicateStages.body.message, /duplicate stage/i);

    const invalidCategory = await state.adminAgent
      .post('/api/admin/workflows')
      .send({
        name: `Bad Category Workflow ${tag}`,
        category: `Missing Category ${tag}`,
        stages: [{ name: 'Review', department: department.departmentName }],
      })
      .expect(400);
    assert.match(invalidCategory.body.message, /unknown business category/i);

    const invalidOfficer = await state.adminAgent
      .post('/api/admin/workflows')
      .send({
        name: `Bad Officer Workflow ${tag}`,
        category: 'All categories',
        stages: [{ name: 'Review', department: department.departmentName, officerId: new mongoose.Types.ObjectId().toString() }],
      })
      .expect(400);
    assert.match(invalidOfficer.body.message, /not available/i);

    const missingStages = await state.adminAgent
      .post('/api/admin/workflows')
      .send({ name: `Empty Workflow ${tag}`, category: 'All categories', stages: [] })
      .expect(400);
    assert.match(missingStages.body.message, /at least one review stage/i);

    const valid = await state.adminAgent
      .post('/api/admin/workflows')
      .send({
        name: `Valid Workflow ${tag}`,
        category: 'all categories',
        active: true,
        stages: [
          { name: 'Review', department: department.departmentName.toLowerCase(), officerId: officer._id.toString() },
          { name: 'Final review', department: department._id.toString() },
        ],
      })
      .expect(201);
    workflowId = valid.body.workflow.id;
    assert.equal(valid.body.workflow.category, 'All categories');
    assert.equal(valid.body.workflow.stages[0].department, department.departmentName);
    assert.equal(valid.body.workflow.stages[0].officerId, officer._id.toString());
    assert.equal(valid.body.workflow.stages[1].department, department.departmentName);
  } finally {
    if (workflowId) {
      await state.adminAgent.delete(`/api/admin/workflows/${workflowId}`).catch(() => {});
    }
    await AuditLog.deleteMany({ performedBy: state.admin._id, targetType: 'Workflow' });
    await Setting.updateOne({ key: 'workflows' }, { $pull: { value: { id: workflowId } } }).catch(() => {});
    await User.deleteOne({ _id: officer._id });
    await Department.deleteOne({ _id: department._id });
  }
});

test('category deletion checks business and approval references case-insensitively', async () => {
  const { default: Business } = await import('../models/Business.js');
  const { default: ApprovalCatalogue } = await import('../models/ApprovalCatalogue.js');
  const tag = `${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}`;
  const category = `Case Guard Category ${tag}`;
  let business = null;
  let approval = null;

  try {
    await state.adminAgent
      .post('/api/admin/categories')
      .send({ name: category })
      .expect(201);
    const duplicateCategory = await state.adminAgent
      .post('/api/admin/categories')
      .send({ name: category.toUpperCase() })
      .expect(400);
    assert.match(duplicateCategory.body.message, /already exists/i);
    const blankCategory = await state.adminAgent
      .post('/api/admin/categories')
      .send({ name: '   ' })
      .expect(400);
    assert.match(blankCategory.body.message, /category name/i);

    business = await Business.create({
      owner: state.admin._id,
      businessName: `Case Guard Business ${tag}`,
      category,
      businessType: 'Partnership',
      address: '101 Case Guard Street',
      district: 'Pune',
      city: 'Pune',
      state: 'Maharashtra',
      pincode: '411001',
      registrationNumber: `CASE-GUARD-${tag}`,
    });

    const blockedByBusiness = await state.adminAgent
      .delete(`/api/admin/categories/${encodeURIComponent(category.toLowerCase())}`)
      .expect(409);
    assert.match(blockedByBusiness.body.message, /in use by a business/i);
    let categories = await state.adminAgent.get('/api/admin/categories').expect(200);
    assert.ok(categories.body.categories.includes(category));

    await Business.deleteOne({ _id: business._id });
    business = null;

    approval = await ApprovalCatalogue.create({
      approvalName: `Case Guard Approval ${tag}`,
      department: state.department.id,
      businessCategory: [category],
      requiredDocuments: ['Fixture document (demo)'],
      status: 'potential',
    });

    const blockedByApproval = await state.adminAgent
      .delete(`/api/admin/categories/${encodeURIComponent(category.toLowerCase())}`)
      .expect(409);
    assert.match(blockedByApproval.body.message, /in use by a business, approval/i);
    categories = await state.adminAgent.get('/api/admin/categories').expect(200);
    assert.ok(categories.body.categories.includes(category));

    await ApprovalCatalogue.deleteOne({ _id: approval._id });
    approval = null;

    await state.adminAgent
      .delete(`/api/admin/categories/${encodeURIComponent(category)}`)
      .expect(200);
    categories = await state.adminAgent.get('/api/admin/categories').expect(200);
    assert.equal(categories.body.categories.includes(category), false);
  } finally {
    if (business) await Business.deleteOne({ _id: business._id });
    if (approval) await ApprovalCatalogue.deleteOne({ _id: approval._id });
    const categories = await state.adminAgent.get('/api/admin/categories').catch(() => null);
    if (categories?.body?.categories?.some((item) => item.toLowerCase() === category.toLowerCase())) {
      await state.adminAgent.delete(`/api/admin/categories/${encodeURIComponent(category)}`).catch(() => {});
    }
    await AuditLog.deleteMany({ performedBy: state.admin._id, targetId: 'businessCategories' });
  }
});

test('approval creation requires existing departments and configured categories', async () => {
  const { default: Department } = await import('../models/Department.js');
  const tag = `${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}`;
  let approvalId = '';
  const countBefore = await Department.countDocuments();

  try {
    const missingDepartment = await state.adminAgent
      .post('/api/admin/approvals')
      .send({
        name: `Missing Dept Approval ${tag}`,
        department: `Not A Real Dept ${tag}`,
        categories: ['Retail/Shops'],
        requiredDocuments: ['Fixture document (demo)'],
      })
      .expect(400);
    assert.match(missingDepartment.body.message, /existing department/i);
    assert.equal(await Department.countDocuments(), countBefore, 'approval creation must not auto-create departments');

    const missingCategory = await state.adminAgent
      .post('/api/admin/approvals')
      .send({
        name: `Bad Category Approval ${tag}`,
        department: state.department.name,
        categories: [`Not A Category ${tag}`],
        requiredDocuments: ['Fixture document (demo)'],
      })
      .expect(400);
    assert.match(missingCategory.body.message, /unknown business category/i);

    const created = await state.adminAgent
      .post('/api/admin/approvals')
      .send({
        name: `Validated Approval ${tag}`,
        department: state.department.name,
        categories: ['retail/shops'],
        requiredDocuments: ['Fixture document (demo)'],
        isDemoData: 'false',
      })
      .expect(201);
    approvalId = created.body.approval.id;
    assert.equal(created.body.approval.isDemoData, false);
    assert.deepEqual(created.body.approval.categories, ['Retail/Shops']);
  } finally {
    if (approvalId) {
      await state.adminAgent.delete(`/api/admin/approvals/${approvalId}`).catch(() => {});
    }
    await AuditLog.deleteMany({ performedBy: state.admin._id, targetId: approvalId });
  }
});

test('assigning draft applications or invalid department ids is rejected', async () => {
  const { default: Business } = await import('../models/Business.js');
  const { default: Department } = await import('../models/Department.js');
  const { default: ApprovalCatalogue } = await import('../models/ApprovalCatalogue.js');
  const tag = `${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}`;
  const approval = await ApprovalCatalogue.create({
    approvalName: `Assignment Guard Approval ${tag}`,
    department: state.department.id,
    businessCategory: ['Retail/Shops'],
    requiredDocuments: ['Fixture document (demo)'],
    status: 'potential',
  });
  const business = await Business.create({
    owner: state.admin._id,
    businessName: `Assignment Guard Business ${tag}`,
    category: 'Retail/Shops',
    businessType: 'Partnership',
    address: '101 Assignment Street',
    district: 'Pune',
    city: 'Pune',
    state: 'Maharashtra',
    pincode: '411001',
    registrationNumber: `ASSIGN-GUARD-${tag}`,
  });
  const baseApplication = {
    business: business._id,
    submittedBy: state.admin._id,
    approval: approval._id,
    approvalName: approval.approvalName,
    department: state.department.id,
    applicationDetails: {
      applicant: { fullName: 'Assignment Applicant', email: 'assignment@test.local', phone: '+91 9000000000' },
      formValues: { applicationPurpose: 'New approval / registration' },
    },
  };
  const draft = await Application.create({
    ...baseApplication,
    applicationNumber: `BF-ASSIGN-DRAFT-${tag.toUpperCase()}`,
    status: 'Draft',
  });
  const submitted = await Application.create({
    ...baseApplication,
    applicationNumber: `BF-ASSIGN-SUB-${tag.toUpperCase()}`,
    status: 'Submitted',
    submittedAt: new Date(),
  });
  const otherDepartment = await Department.create({
    departmentName: `Assignment Other Dept ${tag}`,
    status: 'active',
  });
  const otherOfficer = await User.create({
    name: `Assignment Other Officer ${tag}`,
    email: `assignment.other.officer.${tag}@test.local`,
    password: 'Officer@12345',
    role: 'officer',
    department: otherDepartment._id,
    accountStatus: 'active',
  });

  try {
    const draftAssign = await state.adminAgent
      .patch(`/api/admin/applications/${draft._id}/assign`)
      .send({ officerId: state.officer.id })
      .expect(409);
    assert.match(draftAssign.body.message, /draft applications cannot be assigned/i);

    const invalidDepartment = await state.adminAgent
      .patch(`/api/admin/applications/${submitted._id}/assign`)
      .send({ officerId: state.officer.id, departmentId: 'not-an-object-id' })
      .expect(400);
    assert.match(invalidDepartment.body.message, /valid department/i);

    const missingDepartment = await state.adminAgent
      .patch(`/api/admin/applications/${submitted._id}/assign`)
      .send({ officerId: state.officer.id, departmentId: new mongoose.Types.ObjectId().toString() })
      .expect(400);
    assert.match(missingDepartment.body.message, /not available/i);
    assert.equal((await Application.findById(submitted._id)).assignedOfficer, null);

    const wrongDepartment = await state.adminAgent
      .patch(`/api/admin/applications/${submitted._id}/assign`)
      .send({ officerId: otherOfficer._id.toString() })
      .expect(400);
    assert.match(wrongDepartment.body.message, /different department/i);
    const unchanged = await Application.findById(submitted._id);
    assert.equal(unchanged.assignedOfficer, null);

    const assigned = await state.adminAgent
      .patch(`/api/admin/applications/${submitted._id}/assign`)
      .send({ officerId: state.officer.id, departmentId: state.department.id })
      .expect(200);
    assert.equal(assigned.body.application.assignedOfficerId, state.officer.id);
    assert.equal(assigned.body.application.departmentId, state.department.id);
  } finally {
    await Notification.deleteMany({ relatedApplication: { $in: [draft._id, submitted._id] } });
    await AuditLog.deleteMany({ targetId: { $in: [draft._id.toString(), submitted._id.toString()] } });
    await Application.deleteMany({ _id: { $in: [draft._id, submitted._id] } });
    await Business.deleteOne({ _id: business._id });
    await ApprovalCatalogue.deleteOne({ _id: approval._id });
    await User.deleteOne({ _id: otherOfficer._id });
    await Department.deleteOne({ _id: otherDepartment._id });
  }
});

test('business deletion is blocked when linked manual documents exist', async () => {
  const { default: Business } = await import('../models/Business.js');
  const { default: Document } = await import('../models/Document.js');
  const tag = `${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}`;
  const business = await Business.create({
    owner: state.admin._id,
    businessName: `Document Guard Business ${tag}`,
    category: 'Retail/Shops',
    businessType: 'Partnership',
    address: '101 Document Guard Street',
    district: 'Pune',
    city: 'Pune',
    state: 'Maharashtra',
    pincode: '411001',
    registrationNumber: `DOC-GUARD-${tag}`,
  });
  let documentId = '';

  try {
    const uploaded = await state.adminAgent
      .post('/api/documents')
      .field('businessId', business._id.toString())
      .field('documentType', 'Supporting Document')
      .attach('file', PDF_BUFFER, { filename: 'guard-document.pdf', contentType: 'application/pdf' })
      .expect(201);
    documentId = uploaded.body.document.id;

    const blocked = await state.adminAgent
      .delete(`/api/businesses/${business._id}`)
      .expect(409);
    assert.match(blocked.body.message, /documents/i);
    assert.ok(await Business.exists({ _id: business._id }));

    await state.adminAgent.delete(`/api/documents/${documentId}`).expect(200);
    documentId = '';
    await state.adminAgent.delete(`/api/businesses/${business._id}`).expect(200);
  } finally {
    if (documentId) await Document.deleteOne({ _id: documentId });
    await Business.deleteOne({ _id: business._id });
    await AuditLog.deleteMany({ targetId: { $in: [business._id.toString(), documentId].filter(Boolean) } });
  }
});

test('long multiline rejection reasons remain owner-visible while audit and activity stay concise', async () => {
  const { default: Business } = await import('../models/Business.js');
  const { default: Department } = await import('../models/Department.js');
  const { default: ApprovalCatalogue } = await import('../models/ApprovalCatalogue.js');
  const tag = `${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}`;
  const department = await Department.create({
    departmentName: `Rejection Reason Dept ${tag}`,
    status: 'active',
  });
  const approval = await ApprovalCatalogue.create({
    approvalName: `Rejection Reason Approval ${tag}`,
    department: department._id,
    businessCategory: ['Retail/Shops'],
    requiredDocuments: ['Fixture document (demo)'],
    status: 'potential',
  });
  const owner = await User.create({
    name: `Rejection Reason Owner ${tag}`,
    email: `rejection.reason.owner.${tag}@test.local`,
    password: 'Owner@12345',
    role: 'business',
    accountStatus: 'active',
  });
  const officer = await User.create({
    name: `Rejection Reason Officer ${tag}`,
    email: `rejection.reason.officer.${tag}@test.local`,
    password: 'Officer@12345',
    role: 'officer',
    department: department._id,
    accountStatus: 'active',
  });
  const business = await Business.create({
    owner: owner._id,
    businessName: `Rejection Reason Business ${tag}`,
    category: 'Retail/Shops',
    businessType: 'Partnership',
    address: '101 Rejection Street',
    district: 'Pune',
    city: 'Pune',
    state: 'Maharashtra',
    pincode: '411001',
    registrationNumber: `REJECT-REASON-${tag}`,
  });
  const applicationNumber = `BF-REJECT-${tag.toUpperCase()}`;
  const application = await Application.create({
    applicationNumber,
    business: business._id,
    submittedBy: owner._id,
    approval: approval._id,
    approvalName: approval.approvalName,
    department: department._id,
    assignedOfficer: officer._id,
    status: 'Submitted',
    submittedAt: new Date(),
    applicationDetails: {
      applicant: { fullName: owner.name, email: owner.email, phone: '+91 9000000005' },
      formValues: { applicationPurpose: 'New approval / registration' },
    },
  });
  const ownerAgent = request.agent(app);
  const officerAgent = request.agent(app);
  const reason = `Rejected due to incomplete documents.\nPlease upload the corrected premises lease and ownership proof. ${'detail '.repeat(60)}`;

  try {
    await ownerAgent
      .post('/api/auth/login')
      .send({ email: owner.email, password: 'Owner@12345' })
      .expect(200);
    await officerAgent
      .post('/api/auth/login')
      .send({ email: officer.email, password: 'Officer@12345' })
      .expect(200);

    const rejected = await officerAgent
      .patch(`/api/officer/applications/${application._id}/status`)
      .send({ status: 'Rejected', reason })
      .expect(200);
    assert.equal(rejected.body.application.status, 'rejected');

    const ownerView = await ownerAgent.get(`/api/applications/${application._id}`).expect(200);
    const latestRemark = ownerView.body.application.officerRemarks.at(-1);
    assert.ok(latestRemark.text.includes('Rejected due to incomplete documents. Please upload the corrected premises lease'));
    assert.equal(latestRemark.text.includes('\n'), false);
    const latestHistory = ownerView.body.application.statusHistory.at(-1);
    assert.ok(latestHistory.note.startsWith('Your application has been rejected.'));
    assert.ok(latestHistory.note.length < 300);
    assert.equal(latestHistory.note.includes('\n'), false);

    const ownerNotifications = await ownerAgent.get('/api/notifications').expect(200);
    const rejectionNotification = ownerNotifications.body.notifications.find(
      (item) => item.title === 'Application rejected' && item.applicationId === applicationNumber,
    );
    assert.ok(rejectionNotification);
    assert.ok(rejectionNotification.message.includes('Rejected due to incomplete documents.'));
    assert.equal(rejectionNotification.message.includes('\n'), false);
    assert.ok(rejectionNotification.message.length <= 1500);

    const audit = await state.adminAgent
      .get('/api/admin/audit-logs')
      .query({ search: applicationNumber })
      .expect(200);
    const rejectionLog = audit.body.logs.find((log) => (
      log.action === 'Application rejected' && log.targetId === application._id.toString()
    ));
    assert.ok(rejectionLog);
    assert.equal(rejectionLog.detail, `Application ${applicationNumber} moved to Rejected.`);
    assert.equal(rejectionLog.detail.includes('premises lease'), false);
  } finally {
    await Notification.deleteMany({ relatedApplication: application._id });
    await AuditLog.deleteMany({ targetId: application._id.toString() });
    await Application.deleteOne({ _id: application._id });
    await Business.deleteOne({ _id: business._id });
    await ApprovalCatalogue.deleteOne({ _id: approval._id });
    await Department.deleteOne({ _id: department._id });
    await User.deleteMany({ _id: { $in: [owner._id, officer._id] } });
  }
});

test('submission requires complete application details and valid business categories', async () => {
  const { default: Business } = await import('../models/Business.js');
  const { default: Department } = await import('../models/Department.js');
  const { default: ApprovalCatalogue } = await import('../models/ApprovalCatalogue.js');
  const { default: Document } = await import('../models/Document.js');
  const tag = `${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}`;
  const owner = await User.create({
    name: `Submit Validation Owner ${tag}`,
    email: `submit.validation.owner.${tag}@test.local`,
    password: 'Owner@12345',
    role: 'business',
    accountStatus: 'active',
  });
  const department = await Department.create({
    departmentName: `Submit Validation Dept ${tag}`,
    status: 'active',
  });
  const approval = await ApprovalCatalogue.create({
    approvalName: `Submit Validation Approval ${tag}`,
    department: department._id,
    businessCategory: ['Retail/Shops'],
    requiredDocuments: ['Required Doc A'],
    status: 'potential',
  });
  const ownerAgent = request.agent(app);
  let businessId = '';
  let applicationMongoId = '';
  const createdAuditIds = [];

  try {
    await ownerAgent
      .post('/api/auth/login')
      .send({ email: owner.email, password: 'Owner@12345' })
      .expect(200);

    const badCategory = await ownerAgent
      .post('/api/businesses')
      .send({
        businessName: `Submit Validation Business ${tag}`,
        category: `Unknown Category ${tag}`,
        businessType: 'Partnership',
        state: 'Maharashtra',
        district: 'Pune',
        city: 'Pune',
        pincode: '411001',
        fullAddress: '101 Submit Street, Pune 411001',
        registrationNumber: `SUBMIT-VALIDATION-${tag}`,
      })
      .expect(400);
    assert.match(badCategory.body.message, /valid business category/i);

    const businessResponse = await ownerAgent
      .post('/api/businesses')
      .send({
        businessName: `Submit Validation Business ${tag}`,
        category: 'Retail/Shops',
        businessType: 'Partnership',
        state: 'Maharashtra',
        district: 'Pune',
        city: 'Pune',
        pincode: '411001',
        fullAddress: '101 Submit Street, Pune 411001',
        registrationNumber: `SUBMIT-VALIDATION-${tag}`,
      })
      .expect(201);
    businessId = businessResponse.body.business.id;

    const draft = await ownerAgent
      .post('/api/applications')
      .send({
        businessId,
        approvalId: approval._id.toString(),
        formValues: { applicationPurpose: 'New approval / registration' },
      })
      .expect(201);
    applicationMongoId = draft.body.application.applicationId;

    await ownerAgent
      .post(`/api/applications/${applicationMongoId}/documents`)
      .field('slotId', `req-${approval._id}-0`)
      .field('slotLabel', 'Required Doc A')
      .field('documentType', 'Supporting Document')
      .attach('files', PDF_BUFFER, { filename: 'required-doc-a.pdf', contentType: 'application/pdf' })
      .expect(201);

    const incomplete = await ownerAgent
      .post(`/api/applications/${applicationMongoId}/submit`)
      .expect(400);
    assert.match(incomplete.body.message, /required application details/i);
    assert.match(incomplete.body.message, /full name/i);

    await ownerAgent
      .put(`/api/applications/${applicationMongoId}`)
      .send({
        applicant: {
          fullName: owner.name,
          email: 'not-a-valid-email',
          phone: '+91 9000000009',
          designation: 'Owner',
          idType: 'PAN (demo)',
          idNumber: 'ABCDE1234F',
          correspondenceAddress: '101 Submit Street, Pune 411001',
        },
        formValues: {
          applicationPurpose: 'New approval / registration',
          outletType: 'Single shop',
          operationalNotes: 'Complete details for submit validation test.',
        },
      })
      .expect(200);

    const badEmail = await ownerAgent
      .post(`/api/applications/${applicationMongoId}/submit`)
      .expect(400);
    assert.match(badEmail.body.message, /valid applicant email/i);

    await ownerAgent
      .put(`/api/applications/${applicationMongoId}`)
      .send({ applicant: { email: owner.email }, formValues: { outletType: '' } })
      .expect(200);
    const missingApprovalField = await ownerAgent
      .post(`/api/applications/${applicationMongoId}/submit`)
      .expect(400);
    assert.match(missingApprovalField.body.message, /required approval details/i);
    assert.match(missingApprovalField.body.message, /outlet type/i);

    await ownerAgent
      .put(`/api/applications/${applicationMongoId}`)
      .send({ formValues: { outletType: 'Single shop' } })
      .expect(200);
    const submitted = await ownerAgent
      .post(`/api/applications/${applicationMongoId}/submit`)
      .expect(200);
    assert.equal(submitted.body.application.status, 'submitted');
  } finally {
    const logs = await AuditLog.find({ targetType: 'Application' }).select('_id targetId').lean();
    const appIdStr = applicationMongoId || '';
    for (const log of logs) {
      if (log.targetId === appIdStr) createdAuditIds.push(log._id);
    }
    await AuditLog.deleteMany({ _id: { $in: createdAuditIds } });
    if (applicationMongoId) {
      await Notification.deleteMany({ relatedApplication: applicationMongoId });
      await Document.deleteMany({ application: applicationMongoId });
      await Application.deleteOne({ _id: applicationMongoId });
    }
    if (businessId) {
      await Application.deleteMany({ business: businessId });
      await Business.deleteMany({ _id: businessId });
      await AuditLog.deleteMany({ targetId: businessId });
    }
    await ApprovalCatalogue.deleteOne({ _id: approval._id });
    await Department.deleteOne({ _id: department._id });
    await User.deleteOne({ _id: owner._id });
  }
});

test('editing a renewal draft to another approval clears a stale compliance link', async () => {
  const { default: Business } = await import('../models/Business.js');
  const { default: Department } = await import('../models/Department.js');
  const { default: ApprovalCatalogue } = await import('../models/ApprovalCatalogue.js');
  const { default: ComplianceRecord } = await import('../models/ComplianceRecord.js');
  const tag = `${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}`;
  const department = await Department.create({
    departmentName: `Stale Link Dept ${tag}`,
    status: 'active',
  });
  const approvalA = await ApprovalCatalogue.create({
    approvalName: `Stale Link Approval A ${tag}`,
    department: department._id,
    businessCategory: ['Retail/Shops'],
    requiredDocuments: ['Fixture document (demo)'],
    status: 'potential',
  });
  const approvalB = await ApprovalCatalogue.create({
    approvalName: `Stale Link Approval B ${tag}`,
    department: department._id,
    businessCategory: ['Retail/Shops'],
    requiredDocuments: ['Fixture document (demo)'],
    status: 'potential',
  });
  const owner = await User.create({
    name: `Stale Link Owner ${tag}`,
    email: `stale.link.owner.${tag}@test.local`,
    password: 'Owner@12345',
    role: 'business',
    accountStatus: 'active',
  });
  const business = await Business.create({
    owner: owner._id,
    businessName: `Stale Link Business ${tag}`,
    category: 'Retail/Shops',
    businessType: 'Partnership',
    address: '101 Stale Link Street',
    district: 'Pune',
    city: 'Pune',
    state: 'Maharashtra',
    pincode: '411001',
    registrationNumber: `STALE-LINK-${tag}`,
  });
  const complianceRecord = await ComplianceRecord.create({
    business: business._id,
    businessName: business.businessName,
    approval: approvalA._id,
    approvalName: approvalA.approvalName,
    departmentName: department.departmentName,
    issueDate: new Date('2026-01-01T00:00:00.000Z'),
    expiryDate: new Date('2027-01-01T00:00:00.000Z'),
    history: [],
  });
  const ownerAgent = request.agent(app);
  let applicationId = '';

  try {
    await ownerAgent
      .post('/api/auth/login')
      .send({ email: owner.email, password: 'Owner@12345' })
      .expect(200);

    const draft = await ownerAgent
      .post('/api/applications')
      .send({
        businessId: business._id.toString(),
        approvalId: approvalA._id.toString(),
        complianceRecordId: complianceRecord._id.toString(),
        applicant: {
          fullName: owner.name,
          email: owner.email,
          phone: '+91 9000000006',
          designation: 'Owner',
          idType: 'PAN (demo)',
          idNumber: 'ABCDE1234F',
          correspondenceAddress: '101 Stale Link Street, Pune 411001',
        },
        formValues: {
          applicationPurpose: 'Renewal / continuation (demo)',
          operationalNotes: 'Renewal linked to approval A.',
        },
      })
      .expect(201);
    applicationId = draft.body.application.applicationId;
    assert.equal(draft.body.application.complianceRecordId, complianceRecord._id.toString());

    const updated = await ownerAgent
      .put(`/api/applications/${applicationId}`)
      .send({ approvalId: approvalB._id.toString() })
      .expect(200);
    assert.equal(updated.body.application.approvalId, approvalB._id.toString());
    assert.equal(updated.body.application.complianceRecordId, '');
    const stored = await Application.findById(applicationId);
    assert.equal(stored.complianceRecord, null);
    assert.equal(stored.applicationDetails.complianceRecordId, '');
  } finally {
    await AuditLog.deleteMany({ targetId: applicationId });
    if (applicationId) await Application.deleteOne({ _id: applicationId });
    await ComplianceRecord.deleteOne({ _id: complianceRecord._id });
    await Business.deleteOne({ _id: business._id });
    await ApprovalCatalogue.deleteMany({ _id: { $in: [approvalA._id, approvalB._id] } });
    await Department.deleteOne({ _id: department._id });
    await User.deleteOne({ _id: owner._id });
  }
});

test('remember me controls persistent versus session auth cookies', async () => {
  const findAuthCookie = (response) => (response.headers['set-cookie'] || []).find((cookie) => cookie.startsWith('bizflow_token='));

  const sessionLogin = await request(app)
    .post('/api/auth/login')
    .send({ email: 'admin@test.local', password: 'Admin@12345', remember: false })
    .expect(200);
  const sessionCookie = findAuthCookie(sessionLogin);
  assert.ok(sessionCookie);
  assert.equal(/Max-Age=/i.test(sessionCookie), false);
  assert.equal(/Expires=/i.test(sessionCookie), false);

  const persistentLogin = await request(app)
    .post('/api/auth/login')
    .send({ email: 'admin@test.local', password: 'Admin@12345', remember: true })
    .expect(200);
  const persistentCookie = findAuthCookie(persistentLogin);
  assert.ok(persistentCookie);
  assert.match(persistentCookie, /Max-Age=/i);

  const defaultLogin = await request(app)
    .post('/api/auth/login')
    .send({ email: 'admin@test.local', password: 'Admin@12345' })
    .expect(200);
  const defaultCookie = findAuthCookie(defaultLogin);
  assert.ok(defaultCookie);
  assert.match(defaultCookie, /Max-Age=/i);
});

test('inactive accounts are rejected at login without issuing a session cookie', async () => {
  const email = `inactive.login.${Date.now().toString(36)}@test.local`;
  const user = await User.create({
    name: 'Inactive Login User',
    email,
    password: 'Owner@12345',
    role: 'business',
    accountStatus: 'inactive',
  });

  try {
    const response = await request(app)
      .post('/api/auth/login')
      .send({ email, password: 'Owner@12345' })
      .expect(403);
    assert.match(response.body.message, /deactivated/i);
    assert.equal(
      (response.headers['set-cookie'] || []).some((cookie) => cookie.startsWith('bizflow_token=')),
      false,
    );
  } finally {
    await User.deleteOne({ _id: user._id });
    await AuditLog.deleteMany({ performedBy: user._id });
  }
});

async function createQaFixture(tag, overrides = {}) {
  const { default: Business } = await import('../models/Business.js');
  const { default: Department } = await import('../models/Department.js');
  const { default: ApprovalCatalogue } = await import('../models/ApprovalCatalogue.js');
  const department = await Department.create({
    departmentName: `QA Dept ${tag}`,
    status: overrides.departmentStatus || 'active',
  });
  const approval = await ApprovalCatalogue.create({
    approvalName: `QA Approval ${tag}`,
    department: department._id,
    businessCategory: overrides.approvalCategories || ['Retail/Shops'],
    requiredDocuments: overrides.requiredDocuments || ['Fixture document (demo)'],
    status: overrides.approvalStatus || 'potential',
  });
  const owner = await User.create({
    name: `QA Owner ${tag}`,
    email: `qa.owner.${tag}@test.local`,
    password: 'Owner@12345',
    role: 'business',
    accountStatus: 'active',
  });
  const officer = await User.create({
    name: `QA Officer ${tag}`,
    email: `qa.officer.${tag}@test.local`,
    password: 'Officer@12345',
    role: 'officer',
    accountStatus: 'active',
    department: department._id,
  });
  const business = await Business.create({
    owner: owner._id,
    businessName: `QA Business ${tag}`,
    category: overrides.businessCategory || 'Retail/Shops',
    businessType: 'Partnership',
    address: '101 QA Street',
    district: 'Pune',
    city: 'Pune',
    state: 'Maharashtra',
    pincode: '411001',
    registrationNumber: `QA-${tag}`,
  });
  const adminAgent = request.agent(app);
  const ownerAgent = request.agent(app);
  const officerAgent = request.agent(app);
  await Promise.all([
    adminAgent.post('/api/auth/login').send({ email: 'admin@test.local', password: 'Admin@12345' }).expect(200),
    ownerAgent.post('/api/auth/login').send({ email: owner.email, password: 'Owner@12345' }).expect(200),
    officerAgent.post('/api/auth/login').send({ email: officer.email, password: 'Officer@12345' }).expect(200),
  ]);
  return {
    Business, Department, ApprovalCatalogue,
    department, approval, owner, officer, business,
    adminAgent, ownerAgent, officerAgent,
    applicationIds: [],
  };
}

async function createQaSubmittedApplication(fixture, purpose = 'New approval / registration', extraFormValues = {}) {
  const { owner, business, approval, ownerAgent } = fixture;
  const draft = await ownerAgent
    .post('/api/applications')
    .send({
      businessId: business._id.toString(),
      approvalId: approval._id.toString(),
      applicant: {
        fullName: owner.name,
        email: owner.email,
        phone: '+91 9000000011',
        designation: 'Owner',
        idType: 'PAN (demo)',
        idNumber: 'ABCDE1234F',
        correspondenceAddress: '101 QA Street, Pune 411001',
      },
      formValues: {
        applicationPurpose: purpose,
        outletType: 'Single shop',
        operationalNotes: 'QA regression fixture application.',
        ...extraFormValues,
      },
    })
    .expect(201);
  const applicationId = draft.body.application.applicationId;
  fixture.applicationIds.push(applicationId);
  for (const label of fixture.approval.requiredDocuments || []) {
    await ownerAgent
      .post(`/api/applications/${applicationId}/documents`)
      .field('slotId', `qa-${label}`)
      .field('slotLabel', label)
      .field('documentType', 'Supporting Document')
      .attach('files', PDF_BUFFER, { filename: 'qa-fixture.pdf', contentType: 'application/pdf' })
      .expect(201);
  }
  await ownerAgent.post(`/api/applications/${applicationId}/submit`).expect(200);
  await fixture.adminAgent
    .patch(`/api/admin/applications/${applicationId}/assign`)
    .send({ officerId: fixture.officer._id.toString() })
    .expect(200);
  return applicationId;
}

async function cleanupQaFixture(fixture) {
  const { Business, Department, ApprovalCatalogue, department, approval, owner, officer, business, applicationIds } = fixture;
  const { default: ComplianceRecord } = await import('../models/ComplianceRecord.js');
  const { default: Document } = await import('../models/Document.js');
  const { default: Application } = await import('../models/Application.js');
  const userIds = [owner._id, officer._id];
  const targetIds = [
    department._id.toString(), approval._id.toString(), business._id.toString(),
    ...userIds.map((id) => id.toString()), ...applicationIds,
  ];
  await AuditLog.deleteMany({ $or: [{ performedBy: { $in: userIds } }, { targetId: { $in: targetIds } }] });
  await Notification.deleteMany({
    $or: [{ recipient: { $in: userIds } }, { relatedApplication: { $in: applicationIds } }],
  });
  await Document.deleteMany({ application: { $in: applicationIds } });
  await Application.deleteMany({ _id: { $in: applicationIds } });
  await ComplianceRecord.deleteMany({ business: business._id });
  await Business.deleteOne({ _id: business._id });
  await ApprovalCatalogue.deleteOne({ _id: approval._id });
  await Department.deleteOne({ _id: department._id });
  await User.deleteMany({ _id: { $in: userIds } });
}

test('compliance creation is idempotent per application and permits distinct obligations', async () => {
  const { default: ComplianceRecord } = await import('../models/ComplianceRecord.js');
  const tag = `${Date.now().toString(36)}dup`;
  const fixture = await createQaFixture(tag);
  try {
    const firstId = await createQaSubmittedApplication(fixture);
    await fixture.officerAgent
      .patch(`/api/officer/applications/${firstId}/status`)
      .send({ status: 'approved' })
      .expect(200);
    const records = await ComplianceRecord.find({ business: fixture.business._id, approval: fixture.approval._id });
    assert.equal(records.length, 1);
    const expiryBefore = records[0].expiryDate.toISOString();
    const originalRecordId = records[0]._id.toString();

    // The API rejects a repeated approval request without creating another record.
    await fixture.officerAgent
      .patch(`/api/officer/applications/${firstId}/status`)
      .send({ status: 'approved', reason: 'Repeated approval request.' })
      .expect(400);
    assert.equal(await ComplianceRecord.countDocuments({ business: fixture.business._id, approval: fixture.approval._id }), 1);

    // Reprocessing recovers the record even if the application link was not persisted.
    const unlinkedApplication = await Application.findById(firstId);
    unlinkedApplication.complianceRecord = null;
    unlinkedApplication.applicationDetails.complianceRecordId = '';
    await unlinkedApplication.save();
    await createComplianceForApprovedApplication(unlinkedApplication, fixture.officer);
    assert.equal(await ComplianceRecord.countDocuments({ business: fixture.business._id, approval: fixture.approval._id }), 1);
    const afterRepeat = await ComplianceRecord.findById(originalRecordId);
    const relinkedApplication = await Application.findById(firstId);
    assert.equal(relinkedApplication.complianceRecord.toString(), originalRecordId);
    assert.equal(afterRepeat.expiryDate.toISOString(), expiryBefore);
    assert.equal(afterRepeat.history.length, 1);

    // Concurrent processing of an approved application converges on one record.
    const concurrentId = await createQaSubmittedApplication(fixture);
    await Application.findByIdAndUpdate(concurrentId, { status: 'Approved' });
    const [concurrentApplicationA, concurrentApplicationB] = await Promise.all([
      Application.findById(concurrentId),
      Application.findById(concurrentId),
    ]);
    const [concurrentRecordA, concurrentRecordB] = await Promise.all([
      createComplianceForApprovedApplication(concurrentApplicationA, fixture.officer),
      createComplianceForApprovedApplication(concurrentApplicationB, fixture.officer),
    ]);
    assert.equal(concurrentRecordA._id.toString(), concurrentRecordB._id.toString());
    assert.equal(
      await ComplianceRecord.countDocuments({ business: fixture.business._id, approval: fixture.approval._id }),
      2,
    );

    // A separate application represents a separate obligation, even for the same business and approval.
    const separateId = await createQaSubmittedApplication(fixture);
    const separateApproval = await fixture.officerAgent
      .patch(`/api/officer/applications/${separateId}/status`)
      .send({ status: 'approved' })
      .expect(200);
    assert.notEqual(separateApproval.body.application.complianceRecordId, originalRecordId);
    assert.equal(
      await ComplianceRecord.countDocuments({ business: fixture.business._id, approval: fixture.approval._id }),
      3,
    );

    // A non-renewal cannot use an existing obligation as its compliance target.
    const linkedId = await createQaSubmittedApplication(fixture);
    await Application.findByIdAndUpdate(linkedId, {
      complianceRecord: originalRecordId,
      'applicationDetails.complianceRecordId': originalRecordId,
    });
    const linkedNonRenewal = await fixture.officerAgent
      .patch(`/api/officer/applications/${linkedId}/status`)
      .send({ status: 'approved' })
      .expect(409);
    assert.match(linkedNonRenewal.body.message, /only renewal applications/i);
    const unchanged = await ComplianceRecord.findById(originalRecordId);
    assert.equal(unchanged.expiryDate.toISOString(), expiryBefore);
    assert.equal(unchanged.history.length, 1);

    // Rejected applications do not create a compliance record.
    const rejectedId = await createQaSubmittedApplication(fixture);
    await fixture.officerAgent
      .patch(`/api/officer/applications/${rejectedId}/status`)
      .send({ status: 'rejected', reason: 'The obligation was not approved.' })
      .expect(200);
    const rejected = await Application.findById(rejectedId);
    assert.equal(rejected.status, 'Rejected');
    assert.equal(rejected.complianceRecord, null);
    assert.equal(
      await ComplianceRecord.countDocuments({ business: fixture.business._id, approval: fixture.approval._id }),
      3,
    );
  } finally {
    await cleanupQaFixture(fixture);
  }
});

test('administrators cannot change a peer administrator email or password through user management', async () => {
  const tag = `${Date.now().toString(36)}peer`;
  const peer = await User.create({
    name: 'QA Peer Administrator',
    email: `qa.peer.admin.${tag}@test.local`,
    password: 'Peer@12345',
    role: 'admin',
    accountStatus: 'active',
  });
  const businessUser = await User.create({
    name: 'QA Managed Business User',
    email: `qa.managed.user.${tag}@test.local`,
    password: 'Original@12345',
    role: 'business',
    accountStatus: 'active',
  });
  const adminAgent = request.agent(app);
  const peerAgent = request.agent(app);
  const stalePeerAgent = request.agent(app);
  try {
    await adminAgent.post('/api/auth/login').send({ email: 'admin@test.local', password: 'Admin@12345' }).expect(200);
    await peerAgent.post('/api/auth/login').send({ email: peer.email, password: 'Peer@12345' }).expect(200);
    await stalePeerAgent.post('/api/auth/login').send({ email: peer.email, password: 'Peer@12345' }).expect(200);

    const emailAttempt = await adminAgent
      .patch(`/api/admin/users/${peer._id.toString()}`)
      .send({ email: `changed.${tag}@test.local` })
      .expect(403);
    assert.match(emailAttempt.body.message, /another administrator/i);

    const passwordAttempt = await adminAgent
      .patch(`/api/admin/users/${peer._id.toString()}`)
      .send({ password: 'Changed@12345' })
      .expect(403);
    assert.match(passwordAttempt.body.message, /another administrator/i);

    const unchanged = await User.findById(peer._id).select('+password');
    assert.equal(unchanged.email, peer.email);
    assert.equal(await unchanged.comparePassword('Peer@12345'), true);
    assert.equal(await unchanged.comparePassword('Changed@12345'), false);
    await peerAgent.get('/api/auth/me').expect(200);

    const authorizedUpdate = await adminAgent
      .patch(`/api/admin/users/${businessUser._id.toString()}`)
      .send({
        email: `updated.${tag}@test.local`,
        password: 'Managed@12345',
      })
      .expect(200);
    assert.equal(authorizedUpdate.body.user.email, `updated.${tag}@test.local`);
    const updatedBusinessUser = await User.findById(businessUser._id).select('+password');
    assert.equal(updatedBusinessUser.email, `updated.${tag}@test.local`);
    assert.equal(await updatedBusinessUser.comparePassword('Managed@12345'), true);
    assert.equal(await updatedBusinessUser.comparePassword('Original@12345'), false);

    await peerAgent
      .put('/api/auth/password')
      .send({ currentPassword: 'Peer@12345', newPassword: 'SelfService@12345' })
      .expect(200);
    await peerAgent.get('/api/auth/me').expect(200);
    await stalePeerAgent.get('/api/auth/me').expect(401);
    const afterChange = await User.findById(peer._id).select('+password');
    assert.equal(await afterChange.comparePassword('SelfService@12345'), true);
    await request(app)
      .post('/api/auth/login')
      .send({ email: peer.email, password: 'SelfService@12345' })
      .expect(200);
  } finally {
    await User.deleteMany({ _id: { $in: [peer._id, businessUser._id] } });
    await AuditLog.deleteMany({ $or: [{ performedBy: peer._id }, { targetId: peer._id.toString() }] });
  }
});

test('business creation and update enforce business type, state and contact details', async () => {
  const tag = `${Date.now().toString(36)}bizval`;
  const owner = await User.create({
    name: `QA Business Validation Owner ${tag}`,
    email: `qa.bizval.${tag}@test.local`,
    password: 'Owner@12345',
    role: 'business',
    accountStatus: 'active',
  });
  const ownerAgent = request.agent(app);
  const payload = {
    businessName: `QA Validation Business ${tag}`,
    category: 'Retail/Shops',
    businessType: 'Partnership',
    address: '101 Validation Street',
    district: 'Pune',
    city: 'Pune',
    state: 'Maharashtra',
    pincode: '411001',
    registrationNumber: `QA-VAL-${tag}`,
  };
  try {
    await ownerAgent.post('/api/auth/login').send({ email: owner.email, password: 'Owner@12345' }).expect(200);

    for (const mutation of [
      { businessType: 'Atlantis Enterprise' },
      { state: 'Atlantis' },
      { contactDetails: { email: 'not-an-email', phone: '+91 9000000012' } },
      { contactDetails: { email: 'contact@test.local', phone: 'x' } },
    ]) {
      const response = await ownerAgent
        .post('/api/businesses')
        .send({ ...payload, ...mutation })
        .expect(400);
      assert.ok(response.body.message);
    }

    const created = await ownerAgent
      .post('/api/businesses')
      .send({ ...payload, contactDetails: { email: 'contact@test.local', phone: '+91 9000000012' } })
      .expect(201);
    const businessId = created.body.business.id;
    const badUpdate = await ownerAgent
      .put(`/api/businesses/${businessId}`)
      .send({ state: 'Atlantis' })
      .expect(400);
    assert.match(badUpdate.body.message, /valid state/i);
    await ownerAgent.put(`/api/businesses/${businessId}`).send({ state: 'Goa' }).expect(200);
  } finally {
    const { default: Business } = await import('../models/Business.js');
    await Business.deleteMany({ owner: owner._id });
    await AuditLog.deleteMany({ $or: [{ performedBy: owner._id }, { targetId: owner._id.toString() }] });
    await User.deleteOne({ _id: owner._id });
  }
});

test('admin assignment authorizes officers, preserves history, and avoids duplicate events', async () => {
  const tag = `${Date.now().toString(36)}f06`;
  const fixture = await createQaFixture(tag);
  const createdUserIds = [];
  let application;
  try {
    application = await Application.create({
      applicationNumber: `BF-F06-ASGN-${tag.toUpperCase()}`,
      business: fixture.business._id,
      submittedBy: fixture.owner._id,
      approval: fixture.approval._id,
      approvalName: fixture.approval.approvalName,
      department: fixture.department._id,
      status: 'Submitted',
      submittedAt: new Date(),
      applicationDetails: {
        applicant: { fullName: fixture.owner.name, email: fixture.owner.email },
        formValues: { applicationPurpose: 'New approval / registration' },
      },
    });
    fixture.applicationIds.push(application._id.toString());

    await request(app)
      .patch(`/api/admin/applications/${application._id}/assign`)
      .send({ officerId: fixture.officer._id.toString() })
      .expect(401);
    await fixture.ownerAgent
      .patch(`/api/admin/applications/${application._id}/assign`)
      .send({ officerId: fixture.officer._id.toString() })
      .expect(403);

    const inactiveOfficer = await User.create({
      name: `F06 Inactive Officer ${tag}`,
      email: `f06.inactive.${tag}@test.local`,
      password: 'Officer@12345',
      role: 'officer',
      department: fixture.department._id,
      accountStatus: 'inactive',
    });
    createdUserIds.push(inactiveOfficer._id);
    const inactiveAttempt = await fixture.adminAgent
      .patch(`/api/admin/applications/${application._id}/assign`)
      .send({ officerId: inactiveOfficer._id.toString() })
      .expect(400);
    assert.match(inactiveAttempt.body.message, /account is inactive/i);
    assert.equal((await Application.findById(application._id)).assignedOfficer, null);

    const secondOfficer = await User.create({
      name: `F06 Reassignment Officer ${tag}`,
      email: `f06.reassignment.${tag}@test.local`,
      password: 'Officer@12345',
      role: 'officer',
      department: fixture.department._id,
      accountStatus: 'active',
    });
    createdUserIds.push(secondOfficer._id);
    const initialTimeline = application.timeline.map((event) => event.toObject());
    const initialActivity = application.officerActivity.map((event) => event.toObject());

    const assigned = await fixture.adminAgent
      .patch(`/api/admin/applications/${application._id}/assign`)
      .send({ officerId: fixture.officer._id.toString() })
      .expect(200);
    assert.match(assigned.body.message, /assigned to/i);
    assert.equal(assigned.body.application.assignedOfficerId, fixture.officer._id.toString());

    const firstAssignment = await Application.findById(application._id);
    assert.equal(firstAssignment.timeline.length, initialTimeline.length + 1);
    assert.equal(firstAssignment.officerActivity.length, initialActivity.length + 1);
    assert.ok(firstAssignment.timeline.some((event) => event.label === `Assigned to ${fixture.officer.name}`));
    assert.ok(firstAssignment.officerActivity.some((event) => event.detail === `Assigned to ${fixture.officer.name}`));
    let assignmentNotifications = await Notification.find({ relatedApplication: application._id });
    assert.equal(assignmentNotifications.length, 2);
    assert.ok(assignmentNotifications.some((notification) => (
      notification.recipient.toString() === fixture.officer._id.toString()
    )));
    assert.ok(assignmentNotifications.some((notification) => (
      notification.recipient.toString() === fixture.owner._id.toString()
    )));
    let assignmentAudits = await AuditLog.countDocuments({
      targetType: 'Application',
      targetId: application._id.toString(),
      action: 'Application assigned',
    });
    assert.equal(assignmentAudits, 1);

    const repeat = await fixture.adminAgent
      .patch(`/api/admin/applications/${application._id}/assign`)
      .send({ officerId: fixture.officer._id.toString() })
      .expect(200);
    assert.match(repeat.body.message, /already assigned/i);

    const afterRepeat = await Application.findById(application._id);
    assert.equal(afterRepeat.timeline.length, firstAssignment.timeline.length);
    assert.equal(afterRepeat.officerActivity.length, firstAssignment.officerActivity.length);
    assert.equal(await Notification.countDocuments({ relatedApplication: application._id }), 2);
    assignmentAudits = await AuditLog.countDocuments({
      targetType: 'Application',
      targetId: application._id.toString(),
      action: 'Application assigned',
    });
    assert.equal(assignmentAudits, 1);

    const reassigned = await fixture.adminAgent
      .patch(`/api/admin/applications/${application._id}/assign`)
      .send({ officerId: secondOfficer._id.toString() })
      .expect(200);
    assert.equal(reassigned.body.application.assignedOfficerId, secondOfficer._id.toString());
    const afterReassignment = await Application.findById(application._id);
    assert.equal(afterReassignment.timeline.length, firstAssignment.timeline.length + 1);
    assert.equal(afterReassignment.officerActivity.length, firstAssignment.officerActivity.length + 1);
    assert.ok(afterReassignment.timeline.some((event) => event.label === `Assigned to ${fixture.officer.name}`));
    assert.ok(afterReassignment.timeline.some((event) => event.label === `Assigned to ${secondOfficer.name}`));
    assert.ok(afterReassignment.officerActivity.some((event) => event.detail === `Assigned to ${fixture.officer.name}`));
    assert.ok(afterReassignment.officerActivity.some((event) => event.detail === `Assigned to ${secondOfficer.name}`));
    assignmentNotifications = await Notification.find({ relatedApplication: application._id });
    assert.equal(assignmentNotifications.length, 4);
    assert.ok(assignmentNotifications.some((notification) => (
      notification.recipient.toString() === fixture.officer._id.toString()
    )));
    assert.ok(assignmentNotifications.some((notification) => (
      notification.recipient.toString() === secondOfficer._id.toString()
    )));
    assignmentAudits = await AuditLog.countDocuments({
      targetType: 'Application',
      targetId: application._id.toString(),
      action: 'Application assigned',
    });
    assert.equal(assignmentAudits, 2);

    await Application.findByIdAndUpdate(application._id, { status: 'Approved' });
    const finalizedAttempt = await fixture.adminAgent
      .patch(`/api/admin/applications/${application._id}/assign`)
      .send({ officerId: fixture.officer._id.toString() })
      .expect(409);
    assert.match(finalizedAttempt.body.message, /finalised application cannot be reassigned/i);
  } finally {
    await User.deleteMany({ _id: { $in: createdUserIds } });
    await cleanupQaFixture(fixture);
  }
});

test('deactivating a catalogue approval blocks new applications and renewal creation while preserving compliance records', async () => {
  const { default: ComplianceRecord } = await import('../models/ComplianceRecord.js');
  const tag = `${Date.now().toString(36)}deact`;
  const fixture = await createQaFixture(tag);
  try {
    const firstId = await createQaSubmittedApplication(fixture);
    await fixture.officerAgent
      .patch(`/api/officer/applications/${firstId}/status`)
      .send({ status: 'approved' })
      .expect(200);
    const record = await ComplianceRecord.findOne({ business: fixture.business._id, approval: fixture.approval._id });
    assert.ok(record);

    await fixture.adminAgent.delete(`/api/admin/approvals/${fixture.approval._id.toString()}`).expect(200);
    const hidden = await fixture.ownerAgent.get('/api/approvals').expect(200);
    assert.equal(hidden.body.approvals.some((item) => item.id === fixture.approval._id.toString()), false);
    await fixture.ownerAgent
      .post('/api/applications')
      .send({
        businessId: fixture.business._id.toString(),
        approvalId: fixture.approval._id.toString(),
        formValues: { applicationPurpose: 'New approval / registration' },
      })
      .expect(404);
    const renewalDraft = await fixture.ownerAgent
      .post('/api/applications')
      .send({
        businessId: fixture.business._id.toString(),
        approvalId: fixture.approval._id.toString(),
        complianceRecordId: record._id.toString(),
        formValues: { applicationPurpose: RENEWAL_PURPOSE },
      })
      .expect(201);
    assert.equal(renewalDraft.body.application.complianceRecordId, record._id.toString());

    // The approval remains deactivated; it is not automatically reactivated.
    const stillInactive = await fixture.adminAgent.get(`/api/approvals/${fixture.approval._id.toString()}`);
    assert.equal(stillInactive.status, 200);
    assert.equal(stillInactive.body.approval.status, 'inactive');

    const compliance = await fixture.ownerAgent.get('/api/compliance').expect(200);
    assert.ok(compliance.body.complianceRecords.some((item) => item.id === record._id.toString()));
  } finally {
    await cleanupQaFixture(fixture);
  }
});

test('reports and audit logs support validated date ranges and audit log pagination', async () => {
  const tag = `${Date.now().toString(36)}dates`;
  const fixture = await createQaFixture(tag);
  try {
    const today = new Date().toISOString().slice(0, 10);
    const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
    const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);

    const reports = await fixture.adminAgent
      .get(`/api/admin/reports?dateFrom=${today}&dateTo=${today}`)
      .expect(200);
    assert.ok(Array.isArray(reports.body.trends));
    assert.equal(typeof reports.body.summary.totalApplications, 'number');

    await fixture.adminAgent.get('/api/admin/reports?dateFrom=not-a-date').expect(400);
    await fixture.adminAgent.get(`/api/admin/reports?dateFrom=${tomorrow}&dateTo=${yesterday}`).expect(400);
    await fixture.adminAgent.get('/api/admin/audit-logs?dateTo=bad-date').expect(400);

    const logs = await fixture.adminAgent
      .get(`/api/admin/audit-logs?dateFrom=${yesterday}&dateTo=${tomorrow}&page=1&limit=10`)
      .expect(200);
    assert.ok(Array.isArray(logs.body.logs));
    assert.equal(typeof logs.body.total, 'number');
    assert.equal(typeof logs.body.pages, 'number');
    assert.ok(logs.body.logs.length <= 10);
    for (const entry of logs.body.logs) {
      const date = new Date(entry.at).toISOString().slice(0, 10);
      assert.ok(date >= yesterday && date <= tomorrow);
    }
  } finally {
    await cleanupQaFixture(fixture);
  }
});

test('notification unread count is independent of the list cap and admin user list omits avatars', async () => {
  const tag = `${Date.now().toString(36)}notif`;
  const fixture = await createQaFixture(tag);
  try {
    await Notification.create(Array.from({ length: 205 }, () => ({
      recipient: fixture.owner._id,
      title: 'Older unread notice',
      message: 'Queued notification for unread count regression.',
      type: 'info',
      isRead: false,
    })));
    await User.findByIdAndUpdate(fixture.officer._id, {
      avatarDataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAFgwJ/lQnGAAAAAElFTkSuQmCC',
    });

    const response = await fixture.ownerAgent.get('/api/notifications').expect(200);
    assert.ok(response.body.notifications.length <= 200);
    assert.ok(response.body.unreadCount >= 205);

    const users = await fixture.adminAgent
      .get(`/api/admin/users?search=${encodeURIComponent(fixture.officer.email)}`)
      .expect(200);
    assert.equal(users.body.users.length, 1);
    assert.equal(users.body.users[0].avatarDataUrl, '');
  } finally {
    await cleanupQaFixture(fixture);
  }
});

test('role invariants block department on business accounts and departmentless active officers', async () => {
  const tag = `${Date.now().toString(36)}roleinv`;
  const fixture = await createQaFixture(tag);
  try {
    const badDepartment = await fixture.adminAgent
      .patch(`/api/admin/users/${fixture.owner._id.toString()}`)
      .send({ department: fixture.department._id.toString() })
      .expect(400);
    assert.match(badDepartment.body.message, /officer or admin/i);

    const clearActiveDepartment = await fixture.adminAgent
      .patch(`/api/admin/users/${fixture.officer._id.toString()}`)
      .send({ department: null })
      .expect(400);
    assert.match(clearActiveDepartment.body.message, /department/i);
    const { default: User } = await import('../models/User.js');
    assert.equal((await User.findById(fixture.officer._id)).department.toString(), fixture.department._id.toString());
    const badActivate = await fixture.adminAgent
      .patch(`/api/admin/users/${fixture.officer._id.toString()}/status`)
      .send({ status: 'inactive' })
      .expect(200);
    assert.equal(badActivate.body.user.status, 'inactive');
    await fixture.adminAgent
      .patch(`/api/admin/users/${fixture.officer._id.toString()}`)
      .send({ department: null })
      .expect(200);
    const badReactivate = await fixture.adminAgent
      .patch(`/api/admin/users/${fixture.officer._id.toString()}/status`)
      .send({ status: 'active' })
      .expect(400);
    assert.match(badReactivate.body.message, /department/i);
    const reactivated = await fixture.adminAgent
      .patch(`/api/admin/users/${fixture.officer._id.toString()}/status`)
      .send({ status: 'active', department: fixture.department._id.toString() })
      .expect(200);
    assert.equal(reactivated.body.user.status, 'active');
  } finally {
    await cleanupQaFixture(fixture);
  }
});

test('officers cannot see legacy assigned drafts through status filters', async () => {
  const tag = `${Date.now().toString(36)}draft`;
  const fixture = await createQaFixture(tag);
  try {
    const draft = await fixture.ownerAgent
      .post('/api/applications')
      .send({
        businessId: fixture.business._id.toString(),
        approvalId: fixture.approval._id.toString(),
        formValues: { applicationPurpose: 'New approval / registration' },
      })
      .expect(201);
    const draftId = draft.body.application.applicationId;
    fixture.applicationIds.push(draftId);
    const { default: Application } = await import('../models/Application.js');
    await Application.findByIdAndUpdate(draftId, { assignedOfficer: fixture.officer._id });

    const filtered = await fixture.officerAgent.get('/api/applications?status=draft').expect(200);
    assert.equal(filtered.body.applications.length, 0);
    const unfiltered = await fixture.officerAgent.get('/api/applications').expect(200);
    assert.equal(unfiltered.body.applications.some((item) => item.id === draftId), false);
    await fixture.officerAgent.get(`/api/applications/${draftId}`).expect(403);
  } finally {
    await cleanupQaFixture(fixture);
  }
});

test('workflow validation rejects inactive departments and officers outside the stage department', async () => {
  const tag = `${Date.now().toString(36)}wf`;
  const first = await createQaFixture(`${tag}a`);
  const second = await createQaFixture(`${tag}b`);
  try {
    await first.adminAgent
      .put(`/api/admin/departments/${first.department._id.toString()}`)
      .send({ status: 'inactive' })
      .expect(200);

    const inactiveDept = await second.adminAgent
      .post('/api/admin/workflows')
      .send({
        name: `QA Inactive Dept Workflow ${tag}`,
        category: 'All categories',
        stages: [{ name: 'Inactive stage', department: first.department.departmentName }],
      })
      .expect(400);
    assert.match(inactiveDept.body.message, /inactive/i);

    const mismatchedOfficer = await second.adminAgent
      .post('/api/admin/workflows')
      .send({
        name: `QA Mismatch Workflow ${tag}`,
        category: 'All categories',
        stages: [{
          name: 'Review',
          department: second.department.departmentName,
          officerId: first.officer._id.toString(),
        }],
      })
      .expect(400);
    assert.match(mismatchedOfficer.body.message, /must belong to the department/i);

    const valid = await second.adminAgent
      .post('/api/admin/workflows')
      .send({
        name: `QA Valid Workflow ${tag}`,
        category: 'All categories',
        stages: [{
          name: 'Review',
          department: second.department.departmentName,
          officerId: second.officer._id.toString(),
        }],
      })
      .expect(201);
    await second.adminAgent.delete(`/api/admin/workflows/${encodeURIComponent(valid.body.workflow.id)}`).expect(200);
  } finally {
    await cleanupQaFixture(first);
    await cleanupQaFixture(second);
  }
});

test('trust proxy never trusts forwarded headers by default and production env validation supports explicit configuration', async () => {
  const { parseTrustProxy, validateEnv } = await import('../config/env.js');
  assert.equal(parseTrustProxy(undefined, false), 0);
  assert.equal(parseTrustProxy(undefined, true), 0);
  assert.equal(parseTrustProxy('', true), 0);
  assert.equal(parseTrustProxy('true', true), 1);
  assert.equal(parseTrustProxy('2', true), 2);
  assert.equal(parseTrustProxy('false', true), 0);
  assert.doesNotThrow(() => validateEnv({
    env: {
      NODE_ENV: 'production',
      MONGO_URI: 'mongodb://127.0.0.1:27017/bizflow',
      JWT_SECRET: 'a_strong_unique_production_secret_value_123456',
      CLIENT_URL: 'https://bizflow.example.com',
      TRUST_PROXY: 'true',
    },
  }));
});

test('F-05: active officer department invariant on creation, activation and deactivation', async () => {
  const { default: User } = await import('../models/User.js');
  const { default: Department } = await import('../models/Department.js');
  const tag = `${Date.now().toString(36)}f05off`;
  const fixture = await createQaFixture(tag);
  const createdUserIds = [];
  const createdDepartmentIds = [];

  try {
    const created = await fixture.adminAgent
      .post('/api/admin/users')
      .send({
        name: 'F05 Valid Officer',
        email: `f05.valid.${tag}@test.local`,
        password: 'Officer@12345',
        role: 'officer',
        department: fixture.department._id.toString(),
      })
      .expect(201);
    createdUserIds.push(created.body.user.id);
    assert.equal(created.body.user.departmentId, fixture.department._id.toString());
    const departmentDoc = await Department.findById(fixture.department._id);
    assert.ok(departmentDoc.assignedOfficers.map((id) => id.toString()).includes(created.body.user.id));

    const noDepartment = await fixture.adminAgent
      .post('/api/admin/users')
      .send({
        name: 'F05 Missing Department Officer',
        email: `f05.missing.${tag}@test.local`,
        password: 'Officer@12345',
        role: 'officer',
      })
      .expect(400);
    assert.match(noDepartment.body.message, /department/i);
    assert.equal(await User.exists({ email: `f05.missing.${tag}@test.local` }), null);

    const unknownDepartment = await fixture.adminAgent
      .post('/api/admin/users')
      .send({
        name: 'F05 Unknown Department Officer',
        email: `f05.unknown.${tag}@test.local`,
        password: 'Officer@12345',
        role: 'officer',
        department: new mongoose.Types.ObjectId().toString(),
      })
      .expect(400);
    assert.match(unknownDepartment.body.message, /department is not available/i);

    const inactiveDepartment = await Department.create({ departmentName: `F05 Inactive Dept ${tag}`, status: 'inactive' });
    createdDepartmentIds.push(inactiveDepartment._id);
    const inactiveDeptCreate = await fixture.adminAgent
      .post('/api/admin/users')
      .send({
        name: 'F05 Inactive Department Officer',
        email: `f05.inactivedept.${tag}@test.local`,
        password: 'Officer@12345',
        role: 'officer',
        department: inactiveDepartment._id.toString(),
      })
      .expect(400);
    assert.match(inactiveDeptCreate.body.message, /department is not available/i);

    const legacyOfficer = await User.create({
      name: 'F05 Legacy Active Officer',
      email: `f05.legacy.${tag}@test.local`,
      password: 'Officer@12345',
      role: 'officer',
      accountStatus: 'active',
      department: null,
    });
    createdUserIds.push(legacyOfficer._id.toString());

    const editWithoutDepartment = await fixture.adminAgent
      .patch(`/api/admin/users/${legacyOfficer._id.toString()}`)
      .send({ designation: 'Reviewer' })
      .expect(400);
    assert.match(editWithoutDepartment.body.message, /department/i);
    assert.equal((await User.findById(legacyOfficer._id)).designation, '');

    const assignedDepartment = await fixture.adminAgent
      .patch(`/api/admin/users/${legacyOfficer._id.toString()}`)
      .send({ department: fixture.department._id.toString() })
      .expect(200);
    assert.equal(assignedDepartment.body.user.departmentId, fixture.department._id.toString());

    const deactivated = await fixture.adminAgent
      .patch(`/api/admin/users/${legacyOfficer._id.toString()}/status`)
      .send({ status: 'inactive' })
      .expect(200);
    assert.equal(deactivated.body.user.status, 'inactive');
    const blockedLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: legacyOfficer.email, password: 'Officer@12345' })
      .expect(403);
    assert.match(blockedLogin.body.message, /deactivated/i);

    await fixture.adminAgent
      .patch(`/api/admin/users/${legacyOfficer._id.toString()}`)
      .send({ department: null })
      .expect(200);

    const activateWithoutDepartment = await fixture.adminAgent
      .patch(`/api/admin/users/${legacyOfficer._id.toString()}/status`)
      .send({ status: 'active' })
      .expect(400);
    assert.match(activateWithoutDepartment.body.message, /department/i);
    const activateViaGeneric = await fixture.adminAgent
      .patch(`/api/admin/users/${legacyOfficer._id.toString()}`)
      .send({ accountStatus: 'active' })
      .expect(400);
    assert.match(activateViaGeneric.body.message, /department/i);
    assert.equal((await User.findById(legacyOfficer._id)).accountStatus, 'inactive');

    const activatedWithDepartment = await fixture.adminAgent
      .patch(`/api/admin/users/${legacyOfficer._id.toString()}`)
      .send({ accountStatus: 'active', department: fixture.department._id.toString() })
      .expect(200);
    assert.equal(activatedWithDepartment.body.user.status, 'active');
    assert.equal(activatedWithDepartment.body.user.departmentId, fixture.department._id.toString());
  } finally {
    const { default: AuditLog } = await import('../models/AuditLog.js');
    await AuditLog.deleteMany({
      $or: [
        { performedBy: { $in: createdUserIds } },
        { targetId: { $in: createdUserIds.map((id) => id.toString()) } },
      ],
    });
    await User.deleteMany({ _id: { $in: createdUserIds } });
    await Department.deleteMany({ _id: { $in: createdDepartmentIds } });
    await cleanupQaFixture(fixture);
  }
});

test('F-05: assignment and department deletion enforce valid active officer departments', async () => {
  const { default: User } = await import('../models/User.js');
  const { default: Department } = await import('../models/Department.js');
  const { default: Application } = await import('../models/Application.js');
  const { default: Notification } = await import('../models/Notification.js');
  const { default: AuditLog } = await import('../models/AuditLog.js');
  const tag = `${Date.now().toString(36)}f05asgn`;
  const fixture = await createQaFixture(tag);
  const createdUserIds = [];
  const createdDepartmentIds = [];
  const createdApplicationIds = [];

  try {
    const validApplicationId = await createQaSubmittedApplication(fixture);
    const validAssigned = await Application.findById(validApplicationId);
    assert.equal(validAssigned.assignedOfficer.toString(), fixture.officer._id.toString());

    const draftForSecond = await fixture.ownerAgent
      .post('/api/applications')
      .send({
        businessId: fixture.business._id.toString(),
        approvalId: fixture.approval._id.toString(),
        applicant: {
          fullName: fixture.owner.name,
          email: fixture.owner.email,
          phone: '+91 9000000011',
          designation: 'Owner',
          idType: 'PAN (demo)',
          idNumber: 'ABCDE1234F',
          correspondenceAddress: '101 QA Street, Pune 411001',
        },
        formValues: {
          applicationPurpose: 'New approval / registration',
          outletType: 'Single shop',
          operationalNotes: 'F05 assignment regression fixture application.',
        },
      })
      .expect(201);
    const secondApplicationId = draftForSecond.body.application.applicationId;
    createdApplicationIds.push(secondApplicationId);
    for (const label of fixture.approval.requiredDocuments || []) {
      await fixture.ownerAgent
        .post(`/api/applications/${secondApplicationId}/documents`)
        .field('slotId', `f05-${label}`)
        .field('slotLabel', label)
        .field('documentType', 'Supporting Document')
        .attach('files', PDF_BUFFER, { filename: 'f05.pdf', contentType: 'application/pdf' })
        .expect(201);
    }
    await fixture.ownerAgent.post(`/api/applications/${secondApplicationId}/submit`).expect(200);

    const nullDeptOfficer = await User.create({
      name: 'F05 Null Dept Officer',
      email: `f05.nulldept.${tag}@test.local`,
      password: 'Officer@12345',
      role: 'officer',
      accountStatus: 'active',
      department: null,
    });
    createdUserIds.push(nullDeptOfficer._id.toString());

    const missingDeptAssign = await fixture.adminAgent
      .patch(`/api/admin/applications/${secondApplicationId}/assign`)
      .send({ officerId: nullDeptOfficer._id.toString() })
      .expect(400);
    assert.match(missingDeptAssign.body.message, /no valid active department/i);
    assert.equal((await Application.findById(secondApplicationId)).assignedOfficer, null);

    const danglingDeptOfficer = await User.create({
      name: 'F05 Dangling Dept Officer',
      email: `f05.dangling.${tag}@test.local`,
      password: 'Officer@12345',
      role: 'officer',
      accountStatus: 'active',
      department: new mongoose.Types.ObjectId(),
    });
    createdUserIds.push(danglingDeptOfficer._id.toString());

    const danglingDeptAssign = await fixture.adminAgent
      .patch(`/api/admin/applications/${secondApplicationId}/assign`)
      .send({ officerId: danglingDeptOfficer._id.toString() })
      .expect(400);
    assert.match(danglingDeptAssign.body.message, /no valid active department/i);

    const inactiveDepartment = await Department.create({ departmentName: `F05 Assign Inactive Dept ${tag}`, status: 'inactive' });
    createdDepartmentIds.push(inactiveDepartment._id);
    const inactiveDeptOfficer = await User.create({
      name: 'F05 Inactive Dept Officer',
      email: `f05.inactivedept.${tag}@test.local`,
      password: 'Officer@12345',
      role: 'officer',
      accountStatus: 'active',
      department: inactiveDepartment._id,
    });
    createdUserIds.push(inactiveDeptOfficer._id.toString());

    const inactiveDeptAssign = await fixture.adminAgent
      .patch(`/api/admin/applications/${secondApplicationId}/assign`)
      .send({ officerId: inactiveDeptOfficer._id.toString() })
      .expect(400);
    assert.match(inactiveDeptAssign.body.message, /no valid active department/i);

    const validAssign = await fixture.adminAgent
      .patch(`/api/admin/applications/${secondApplicationId}/assign`)
      .send({ officerId: fixture.officer._id.toString() })
      .expect(200);
    assert.equal(validAssign.body.application.assignedOfficerId, fixture.officer._id.toString());

    const blockedDeletion = await fixture.adminAgent
      .delete(`/api/admin/departments/${fixture.department._id.toString()}`)
      .expect(409);
    assert.match(blockedDeletion.body.message, /active officers|cannot be deleted/i);
    assert.ok(await Department.exists({ _id: fixture.department._id }));
    assert.equal((await User.findById(fixture.officer._id)).department.toString(), fixture.department._id.toString());

    const unusedDepartment = await Department.create({ departmentName: `F05 Unused Dept ${tag}` });
    createdDepartmentIds.push(unusedDepartment._id);
    await fixture.adminAgent
      .delete(`/api/admin/departments/${unusedDepartment._id.toString()}`)
      .expect(200);
    assert.equal(await Department.exists({ _id: unusedDepartment._id }), null);
  } finally {
    const targetIds = [
      ...createdUserIds.map((id) => id.toString()),
      ...createdDepartmentIds.map((id) => id.toString()),
      ...createdApplicationIds,
    ];
    await Notification.deleteMany({
      $or: [{ recipient: { $in: createdUserIds } }, { relatedApplication: { $in: createdApplicationIds } }],
    });
    await AuditLog.deleteMany({
      $or: [{ performedBy: { $in: createdUserIds } }, { targetId: { $in: targetIds } }],
    });
    await Application.deleteMany({ _id: { $in: createdApplicationIds } });
    await User.deleteMany({ _id: { $in: createdUserIds } });
    await Department.deleteMany({ _id: { $in: createdDepartmentIds } });
    await cleanupQaFixture(fixture);
  }
});
// -------------------- F-08: idempotent application assignment --------------------

async function createF08UnassignedApplication(fixture) {
  const { owner, business, approval, ownerAgent } = fixture;
  const draft = await ownerAgent
    .post('/api/applications')
    .send({
      businessId: business._id.toString(),
      approvalId: approval._id.toString(),
      applicant: {
        fullName: owner.name,
        email: owner.email,
        phone: '+91 9000000011',
        designation: 'Owner',
        idType: 'PAN (demo)',
        idNumber: 'ABCDE1234F',
        correspondenceAddress: '101 QA Street, Pune 411001',
      },
      formValues: {
        applicationPurpose: 'New approval / registration',
        outletType: 'Single shop',
        operationalNotes: 'F-08 regression fixture application.',
      },
    })
    .expect(201);
  const applicationId = draft.body.application.applicationId;
  for (const label of fixture.approval.requiredDocuments || []) {
    await ownerAgent
      .post(`/api/applications/${applicationId}/documents`)
      .field('slotId', `f08-${label}`)
      .field('slotLabel', label)
      .field('documentType', 'Supporting Document')
      .attach('files', PDF_BUFFER, { filename: 'f08.pdf', contentType: 'application/pdf' })
      .expect(201);
  }
  await ownerAgent.post(`/api/applications/${applicationId}/submit`).expect(200);
  return applicationId;
}

async function assignmentMetrics(applicationId) {
  const { default: Application } = await import('../models/Application.js');
  const app = await Application.findById(applicationId);
  const notifications = await Notification.countDocuments({ relatedApplication: applicationId });
  const audits = await AuditLog.countDocuments({
    targetId: applicationId,
    action: 'Application assigned',
  });
  return {
    timeline: Array.isArray(app.timeline) ? app.timeline.length : 0,
    officerActivity: Array.isArray(app.officerActivity) ? app.officerActivity.length : 0,
    assignedOfficerId: app.assignedOfficer ? app.assignedOfficer.toString() : null,
    notifications,
    audits,
  };
}

test('F-08 first-time assignment creates exactly one assignment event and two notifications', async () => {
  const tag = `${Date.now().toString(36)}f08first`;
  const fixture = await createQaFixture(tag);
  try {
    const applicationId = await createF08UnassignedApplication(fixture);
    const before = await assignmentMetrics(applicationId);
    assert.equal(before.assignedOfficerId, null);

    const assign = await fixture.adminAgent
      .patch(`/api/admin/applications/${applicationId}/assign`)
      .send({ officerId: fixture.officer._id.toString() })
      .expect(200);
    assert.equal(assign.body.message, `Application assigned to ${fixture.officer.name}.`);
    assert.equal(assign.body.application.assignedOfficerId, fixture.officer._id.toString());

    const after = await assignmentMetrics(applicationId);
    assert.equal(after.officerActivity, before.officerActivity + 1);
    assert.equal(after.timeline, before.timeline + 1);
    assert.equal(after.assignedOfficerId, fixture.officer._id.toString());
    assert.equal(after.notifications, before.notifications + 2, 'officer + business owner notifications');
    assert.equal(after.audits, before.audits + 1);
  } finally {
    await cleanupQaFixture(fixture);
  }
});

test('F-08 repeating the same assignment is idempotent and creates no duplicates', async () => {
  const tag = `${Date.now().toString(36)}f08repeat`;
  const fixture = await createQaFixture(tag);
  try {
    const applicationId = await createF08UnassignedApplication(fixture);
    await fixture.adminAgent
      .patch(`/api/admin/applications/${applicationId}/assign`)
      .send({ officerId: fixture.officer._id.toString() })
      .expect(200);
    const first = await assignmentMetrics(applicationId);

    const repeated = await fixture.adminAgent
      .patch(`/api/admin/applications/${applicationId}/assign`)
      .send({ officerId: fixture.officer._id.toString() })
      .expect(200);
    assert.match(repeated.body.message, /already assigned/);

    const second = await assignmentMetrics(applicationId);
    assert.equal(second.officerActivity, first.officerActivity, 'officerActivity unchanged');
    assert.equal(second.timeline, first.timeline, 'timeline unchanged');
    assert.equal(second.notifications, first.notifications, 'no duplicate notifications');
    assert.equal(second.audits, first.audits, 'no duplicate audit entry');
  } finally {
    await cleanupQaFixture(fixture);
  }
});

test('F-08 reassigning to another officer and back preserves legitimate events', async () => {
  const tag = `${Date.now().toString(36)}f08reassign`;
  const fixture = await createQaFixture(tag);
  const officerTwo = await User.create({
    name: 'F-08 Officer Two',
    email: `f08.officer2.${tag}@test.local`,
    password: 'Officer@12345',
    role: 'officer',
    accountStatus: 'active',
    department: fixture.department._id,
  });
  try {
    const applicationId = await createF08UnassignedApplication(fixture);
    await fixture.adminAgent
      .patch(`/api/admin/applications/${applicationId}/assign`)
      .send({ officerId: fixture.officer._id.toString() })
      .expect(200);
    let events = await assignmentMetrics(applicationId);
    assert.equal(events.officerActivity, 1);

    const toTwo = await fixture.adminAgent
      .patch(`/api/admin/applications/${applicationId}/assign`)
      .send({ officerId: officerTwo._id.toString() })
      .expect(200);
    assert.match(toTwo.body.message, /assigned to F-08 Officer Two/);
    events = await assignmentMetrics(applicationId);
    assert.equal(events.officerActivity, 2, 'reassignment to another officer creates an event');
    assert.equal(events.assignedOfficerId, officerTwo._id.toString());

    const backToOne = await fixture.adminAgent
      .patch(`/api/admin/applications/${applicationId}/assign`)
      .send({ officerId: fixture.officer._id.toString() })
      .expect(200);
    assert.match(backToOne.body.message, /assigned to QA Officer/);
    events = await assignmentMetrics(applicationId);
    assert.equal(events.officerActivity, 3, 'reassignment back to original officer creates an event');
    assert.equal(events.assignedOfficerId, fixture.officer._id.toString());
  } finally {
    await User.deleteOne({ _id: officerTwo._id });
    await cleanupQaFixture(fixture);
  }
});

test('F-08 concurrent identical assignment requests create only one event', async () => {
  const tag = `${Date.now().toString(36)}f08concurrent`;
  const fixture = await createQaFixture(tag);
  const adminAgentB = request.agent(app);
  await adminAgentB.post('/api/auth/login').send({ email: 'admin@test.local', password: 'Admin@12345' }).expect(200);
  try {
    const applicationId = await createF08UnassignedApplication(fixture);
    const before = await assignmentMetrics(applicationId);

    const [firstResponse, secondResponse] = await Promise.all([
      fixture.adminAgent
        .patch(`/api/admin/applications/${applicationId}/assign`)
        .send({ officerId: fixture.officer._id.toString() }),
      adminAgentB
        .patch(`/api/admin/applications/${applicationId}/assign`)
        .send({ officerId: fixture.officer._id.toString() }),
    ]);
    assert.equal(firstResponse.status, 200);
    assert.equal(secondResponse.status, 200);
    const messages = [firstResponse.body.message, secondResponse.body.message].sort();
    assert.match(messages[0], /Application assigned/);
    assert.match(messages[1], /already assigned/);

    const after = await assignmentMetrics(applicationId);
    assert.equal(after.officerActivity, before.officerActivity + 1, 'concurrent identical requests create a single activity entry');
    assert.equal(after.timeline, before.timeline + 1, 'concurrent identical requests create a single timeline entry');
    assert.equal(after.notifications, before.notifications + 2, 'no duplicate notifications under concurrency');
    assert.equal(after.audits, before.audits + 1, 'no duplicate audit entry under concurrency');
  } finally {
    await cleanupQaFixture(fixture);
  }
});

test('F-08 audit history remains accurate and immutable across assignments', async () => {
  const tag = `${Date.now().toString(36)}f08audit`;
  const fixture = await createQaFixture(tag);
  try {
    const applicationId = await createF08UnassignedApplication(fixture);
    await fixture.adminAgent
      .patch(`/api/admin/applications/${applicationId}/assign`)
      .send({ officerId: fixture.officer._id.toString() })
      .expect(200);
    await fixture.adminAgent
      .patch(`/api/admin/applications/${applicationId}/assign`)
      .send({ officerId: fixture.officer._id.toString() })
      .expect(200);

    const auditEntries = await AuditLog.find({
      targetId: applicationId,
      action: 'Application assigned',
    }).sort({ timestamp: 1 });
    assert.equal(auditEntries.length, 1, 'only one application-assigned audit entry');
    assert.match(auditEntries[0].details, /assigned to QA Officer/);

    const officerActivity = await Application.findById(applicationId).select('officerActivity');
    assert.equal(officerActivity.officerActivity.length, 1, 'single immutable officer activity entry');
    assert.equal(officerActivity.officerActivity[0].action, 'Application assigned');
  } finally {
    await cleanupQaFixture(fixture);
  }
});
// -------------------- F-09: approval deactivation does not break compliance renewal --------------------

async function createF09ComplianceRecord(fixture, expiryOffsetDays) {
  const { default: ComplianceRecord } = await import('../models/ComplianceRecord.js');
  const { business, approval, department } = fixture;
  const now = new Date();
  const issueDate = new Date(now);
  issueDate.setFullYear(issueDate.getFullYear() - 1);
  const expiryDate = new Date(now);
  expiryDate.setDate(expiryDate.getDate() + (typeof expiryOffsetDays === 'number' ? expiryOffsetDays : 365));
  return await ComplianceRecord.create({
    business: business._id,
    businessName: business.businessName,
    approval: approval._id,
    approvalName: approval.approvalName,
    departmentName: (department && department.departmentName) || 'QA Dept',
    issueDate,
    expiryDate,
    history: [{
      title: 'Approval recorded',
      date: issueDate.toISOString().slice(0, 10),
      note: 'Linked to existing approved application.',
      applicationId: '',
      applicationNumber: '',
    }],
    isDemoData: false,
  });
}

async function submitF09Renewal(ownerAgent, applicationId, requiredDocuments) {
  for (let i = 0; i < (requiredDocuments || []).length; i += 1) {
    await ownerAgent
      .post(`/api/applications/${applicationId}/documents`)
      .field('slotId', `f09-${i}`)
      .field('slotLabel', requiredDocuments[i])
      .field('documentType', 'Supporting Document')
      .attach('files', PDF_BUFFER, { filename: `f09-${i}.pdf`, contentType: 'application/pdf' })
      .expect(201);
  }
  return await ownerAgent.post(`/api/applications/${applicationId}/submit`).expect(200);
}

async function assignAndApproveF09(adminAgent, officerAgent, applicationId, officerId) {
  await adminAgent
    .patch(`/api/admin/applications/${applicationId}/assign`)
    .send({ officerId })
    .expect(200);
  return await officerAgent
    .patch(`/api/officer/applications/${applicationId}/status`)
    .send({ status: 'Approved', reason: 'Renewal verified.' })
    .expect(200);
}

test('F-09 new application using an active approval is allowed', async () => {
  const tag = `${Date.now().toString(36)}f09newactive`;
  const fixture = await createQaFixture(tag, { approvalStatus: 'potential' });
  try {
    const draft = await fixture.ownerAgent
      .post('/api/applications')
      .send({
        businessId: fixture.business._id.toString(),
        approvalId: fixture.approval._id.toString(),
        applicant: {
          fullName: fixture.owner.name,
          email: fixture.owner.email,
          phone: '+91 9000000011',
          designation: 'Owner',
          idType: 'PAN (demo)',
          idNumber: 'ABCDE1234F',
          correspondenceAddress: '101 QA Street, Pune 411001',
        },
        formValues: {
          applicationPurpose: 'New approval / registration',
          outletType: 'Single shop',
          operationalNotes: 'F-09 new application on active approval.',
        },
      })
      .expect(201);
    assert.equal(draft.body.application.status, 'draft');
    assert.equal(draft.body.application.approvalId, fixture.approval._id.toString());
    assert.equal(draft.body.application.complianceRecordId, '');
  } finally {
    await cleanupQaFixture(fixture);
  }
});

test('F-09 new application using an inactive approval is rejected', async () => {
  const tag = `${Date.now().toString(36)}f09newinactive`;
  const fixture = await createQaFixture(tag, { approvalStatus: 'inactive' });
  try {
    await fixture.ownerAgent
      .post('/api/applications')
      .send({
        businessId: fixture.business._id.toString(),
        approvalId: fixture.approval._id.toString(),
        applicant: {
          fullName: fixture.owner.name,
          email: fixture.owner.email,
          phone: '+91 9000000011',
          designation: 'Owner',
          idType: 'PAN (demo)',
          idNumber: 'ABCDE1234F',
          correspondenceAddress: '101 QA Street, Pune 411001',
        },
        formValues: {
          applicationPurpose: 'New approval / registration',
          outletType: 'Single shop',
          operationalNotes: 'F-09 new application on inactive approval.',
        },
      })
      .expect(404);
  } finally {
    await cleanupQaFixture(fixture);
  }
});

test('F-09 renewal using an active approval is allowed', async () => {
  const tag = `${Date.now().toString(36)}f09renewactive`;
  const fixture = await createQaFixture(tag, { approvalStatus: 'potential' });
  const record = await createF09ComplianceRecord(fixture, 365);
  try {
    const draft = await fixture.ownerAgent
      .post('/api/applications')
      .send({
        businessId: fixture.business._id.toString(),
        approvalId: fixture.approval._id.toString(),
        complianceRecordId: record._id.toString(),
        applicant: {
          fullName: fixture.owner.name,
          email: fixture.owner.email,
          phone: '+91 9000000011',
          designation: 'Owner',
          idType: 'PAN (demo)',
          idNumber: 'ABCDE1234F',
          correspondenceAddress: '101 QA Street, Pune 411001',
        },
        formValues: {
          applicationPurpose: 'Renewal / continuation (demo)',
          outletType: 'Single shop',
          operationalNotes: 'F-09 renewal on active approval.',
        },
      })
      .expect(201);
    assert.equal(draft.body.application.complianceRecordId, record._id.toString());
    assert.equal(draft.body.application.status, 'draft');

    await submitF09Renewal(fixture.ownerAgent, draft.body.application.applicationId, fixture.approval.requiredDocuments || []);
    const assigned = await assignAndApproveF09(fixture.adminAgent, fixture.officerAgent, draft.body.application.applicationId, fixture.officer._id.toString());
    assert.equal(assigned.body.application.status, 'approved');

    const { default: ComplianceRecord } = await import('../models/ComplianceRecord.js');
    const updated = await ComplianceRecord.findById(record._id);
    const renewalEntry = (updated.history || []).find((entry) => entry.applicationId === draft.body.application.applicationId);
    assert.ok(renewalEntry, 'renewal history entry preserved');
    assert.ok(new Date(updated.expiryDate) > new Date(record.expiryDate), 'expiry extended by one year');
  } finally {
    await cleanupQaFixture(fixture);
  }
});

test('F-09 renewal using a deactivated approval is allowed without reactivating the approval', async () => {
  const tag = `${Date.now().toString(36)}f09renewinactive`;
  const fixture = await createQaFixture(tag, { approvalStatus: 'inactive' });
  const record = await createF09ComplianceRecord(fixture, 365);
  try {
    const draft = await fixture.ownerAgent
      .post('/api/applications')
      .send({
        businessId: fixture.business._id.toString(),
        approvalId: fixture.approval._id.toString(),
        complianceRecordId: record._id.toString(),
        applicant: {
          fullName: fixture.owner.name,
          email: fixture.owner.email,
          phone: '+91 9000000011',
          designation: 'Owner',
          idType: 'PAN (demo)',
          idNumber: 'ABCDE1234F',
          correspondenceAddress: '101 QA Street, Pune 411001',
        },
        formValues: {
          applicationPurpose: 'Renewal / continuation (demo)',
          outletType: 'Single shop',
          operationalNotes: 'F-09 renewal on deactivated approval.',
        },
      })
      .expect(201);
    assert.equal(draft.body.application.complianceRecordId, record._id.toString());
    assert.equal(draft.body.application.status, 'draft');

    // The approval remains deactivated; it is not automatically reactivated.
    const approvalAfter = await fixture.adminAgent.get(`/api/approvals/${fixture.approval._id.toString()}`);
    // approval detail endpoint returns 200 for admin even when inactive.
    assert.equal(approvalAfter.status, 200);
    assert.equal(approvalAfter.body.approval.status, 'inactive');

    await submitF09Renewal(fixture.ownerAgent, draft.body.application.applicationId, fixture.approval.requiredDocuments || []);
    const assigned = await assignAndApproveF09(fixture.adminAgent, fixture.officerAgent, draft.body.application.applicationId, fixture.officer._id.toString());
    assert.equal(assigned.body.application.status, 'approved');

    // The compliance record is still extended (existing obligation honoured) and the approval stays inactive.
    const { default: ComplianceRecord } = await import('../models/ComplianceRecord.js');
    const updated = await ComplianceRecord.findById(record._id);
    const renewalEntry = (updated.history || []).find((entry) => entry.applicationId === draft.body.application.applicationId);
    assert.ok(renewalEntry, 'renewal history entry preserved for deactivated approval');
    const stillInactive = await fixture.adminAgent.get(`/api/approvals/${fixture.approval._id.toString()}`);
    assert.equal(stillInactive.body.approval.status, 'inactive', 'approval was not reactivated');
  } finally {
    await cleanupQaFixture(fixture);
  }
});

test('F-09 renewal using an expired compliance record is rejected', async () => {
  const tag = `${Date.now().toString(36)}f09expired`;
  const fixture = await createQaFixture(tag, { approvalStatus: 'potential' });
  const record = await createF09ComplianceRecord(fixture, -1); // already expired
  try {
    await fixture.ownerAgent
      .post('/api/applications')
      .send({
        businessId: fixture.business._id.toString(),
        approvalId: fixture.approval._id.toString(),
        complianceRecordId: record._id.toString(),
        applicant: {
          fullName: fixture.owner.name,
          email: fixture.owner.email,
          phone: '+91 9000000011',
          designation: 'Owner',
          idType: 'PAN (demo)',
          idNumber: 'ABCDE1234F',
          correspondenceAddress: '101 QA Street, Pune 411001',
        },
        formValues: {
          applicationPurpose: 'Renewal / continuation (demo)',
          outletType: 'Single shop',
          operationalNotes: 'F-09 renewal on expired compliance record.',
        },
      })
      .expect(409);
  } finally {
    await cleanupQaFixture(fixture);
  }
});

test('F-09 unauthorized renewal attempt is rejected', async () => {
  const tag = `${Date.now().toString(36)}f09unauthorized`;
  const fixture = await createQaFixture(tag, { approvalStatus: 'potential' });
  const record = await createF09ComplianceRecord(fixture, 365);
  // A different business owner who does not own the linked business.
  const otherOwner = await (await import('../models/User.js')).default.create({
    name: 'F-09 Other Owner',
    email: `f09.other.${tag}@test.local`,
    password: 'Owner@12345',
    role: 'business',
    accountStatus: 'active',
  });
  const otherAgent = request.agent(app);
  await otherAgent.post('/api/auth/login').send({ email: otherOwner.email, password: 'Owner@12345' }).expect(200);
  try {
    await otherAgent
      .post('/api/applications')
      .send({
        businessId: fixture.business._id.toString(),
        approvalId: fixture.approval._id.toString(),
        complianceRecordId: record._id.toString(),
        applicant: {
          fullName: otherOwner.name,
          email: otherOwner.email,
          phone: '+91 9000000011',
          designation: 'Owner',
          idType: 'PAN (demo)',
          idNumber: 'ABCDE1234F',
          correspondenceAddress: '101 QA Street, Pune 411001',
        },
        formValues: {
          applicationPurpose: 'Renewal / continuation (demo)',
          outletType: 'Single shop',
          operationalNotes: 'F-09 unauthorized renewal.',
        },
      })
      .expect(403);
  } finally {
    await (await import('../models/User.js')).default.deleteOne({ _id: otherOwner._id });
    await cleanupQaFixture(fixture);
  }
});

test('F-09 renewal history is preserved across renewal approval', async () => {
  const tag = `${Date.now().toString(36)}f09history`;
  const fixture = await createQaFixture(tag, { approvalStatus: 'potential' });
  const record = await createF09ComplianceRecord(fixture, 365);
  const historyBefore = record.history.length;
  try {
    const draft = await fixture.ownerAgent
      .post('/api/applications')
      .send({
        businessId: fixture.business._id.toString(),
        approvalId: fixture.approval._id.toString(),
        complianceRecordId: record._id.toString(),
        applicant: {
          fullName: fixture.owner.name,
          email: fixture.owner.email,
          phone: '+91 9000000011',
          designation: 'Owner',
          idType: 'PAN (demo)',
          idNumber: 'ABCDE1234F',
          correspondenceAddress: '101 QA Street, Pune 411001',
        },
        formValues: {
          applicationPurpose: 'Renewal / continuation (demo)',
          outletType: 'Single shop',
          operationalNotes: 'F-09 renewal history preservation.',
        },
      })
      .expect(201);
    await submitF09Renewal(fixture.ownerAgent, draft.body.application.applicationId, fixture.approval.requiredDocuments || []);
    const assigned = await assignAndApproveF09(fixture.adminAgent, fixture.officerAgent, draft.body.application.applicationId, fixture.officer._id.toString());
    assert.equal(assigned.body.application.status, 'approved');

    const { default: ComplianceRecord } = await import('../models/ComplianceRecord.js');
    const updated = await ComplianceRecord.findById(record._id);
    assert.equal(updated.history.length, historyBefore + 1, 'existing history entries preserved plus new renewal entry');
    const renewalEntry = (updated.history || []).find((entry) => entry.applicationId === draft.body.application.applicationId);
    assert.ok(renewalEntry, 'renewal history entry recorded');
    assert.equal(renewalEntry.applicationNumber, assigned.body.application.applicationNumber);
    assert.equal(updated.business.toString(), fixture.business._id.toString());
    assert.equal(updated.approval.toString(), fixture.approval._id.toString());
  } finally {
    await cleanupQaFixture(fixture);
  }
});

test('F-09 repeated approval of an already-renewed application does not extend again', async () => {
  const tag = `${Date.now().toString(36)}f09alreadyrenewed`;
  const fixture = await createQaFixture(tag, { approvalStatus: 'potential' });
  const record = await createF09ComplianceRecord(fixture, 365);
  try {
    const draft = await fixture.ownerAgent
      .post('/api/applications')
      .send({
        businessId: fixture.business._id.toString(),
        approvalId: fixture.approval._id.toString(),
        complianceRecordId: record._id.toString(),
        applicant: {
          fullName: fixture.owner.name,
          email: fixture.owner.email,
          phone: '+91 9000000011',
          designation: 'Owner',
          idType: 'PAN (demo)',
          idNumber: 'ABCDE1234F',
          correspondenceAddress: '101 QA Street, Pune 411001',
        },
        formValues: {
          applicationPurpose: 'Renewal / continuation (demo)',
          outletType: 'Single shop',
          operationalNotes: 'F-09 already renewed idempotency.',
        },
      })
      .expect(201);
    const applicationId = draft.body.application.applicationId;
    await submitF09Renewal(fixture.ownerAgent, applicationId, fixture.approval.requiredDocuments || []);
    const assigned = await assignAndApproveF09(fixture.adminAgent, fixture.officerAgent, applicationId, fixture.officer._id.toString());
    assert.equal(assigned.body.application.status, 'approved');

    const { default: ComplianceRecord } = await import('../models/ComplianceRecord.js');
    const afterFirst = await ComplianceRecord.findById(record._id);
    const expiryAfterFirst = afterFirst.expiryDate;

    // Re-approving the same finalised application is rejected (no double extension).
    await fixture.officerAgent
      .patch(`/api/officer/applications/${applicationId}/status`)
      .send({ status: 'Approved', reason: 'Duplicate.' })
      .expect(400);

    const afterSecond = await ComplianceRecord.findById(record._id);
    assert.equal(afterSecond.expiryDate.toISOString(), expiryAfterFirst.toISOString(), 'compliance record not extended a second time');
    const renewalEntries = (afterSecond.history || []).filter((entry) => entry.applicationId === applicationId);
    assert.equal(renewalEntries.length, 1, 'single renewal history entry preserved');
  } finally {
    await cleanupQaFixture(fixture);
  }
});


// -------------------- F-10: Approval-specific field mapping --------------------

async function createF10Draft(ownerAgent, businessId, approvalId, formValues, applicantOverride = {}) {
  return await ownerAgent
    .post('/api/applications')
    .send({
      businessId,
      approvalId,
      applicant: {
        fullName: applicantOverride.fullName || 'Test Owner',
        email: applicantOverride.email || 'owner@test.local',
        phone: '+91 9000000011',
        designation: 'Owner',
        idType: 'PAN (demo)',
        idNumber: 'ABCDE1234F',
        correspondenceAddress: '101 QA Street, Pune 411001',
      },
      formValues: {
        applicationPurpose: 'New approval / registration',
        operationalNotes: 'Test operational notes for field mapping.',
        ...formValues,
      },
    })
    .expect(201);
}

async function submitF10Application(ownerAgent, applicationId, requiredDocuments) {
  for (let i = 0; i < (requiredDocuments || []).length; i += 1) {
    await ownerAgent
      .post(`/api/applications/${applicationId}/documents`)
      .field('slotId', `f10-${i}`)
      .field('slotLabel', requiredDocuments[i])
      .field('documentType', 'Supporting Document')
      .attach('files', PDF_BUFFER, { filename: `f10-${i}.pdf`, contentType: 'application/pdf' })
      .expect(201);
  }
  return await ownerAgent.post(`/api/applications/${applicationId}/submit`).expect(200);
}

async function assignAndApproveF10(adminAgent, officerAgent, applicationId, officerId) {
  await adminAgent
    .patch(`/api/admin/applications/${applicationId}/assign`)
    .send({ officerId })
    .expect(200);
  return await officerAgent
    .patch(`/api/officer/applications/${applicationId}/status`)
    .send({ status: 'Approved', reason: 'Field mapping verified.' })
    .expect(200);
}

test('F-10 application using approval A stores only approval A fields (Manufacturing)', async () => {
  const tag = `${Date.now().toString(36)}f10a`;
  const fixture = await createQaFixture(tag, {
    businessCategory: 'Manufacturing',
    approvalCategories: ['Manufacturing'],
  });
  try {
    // Include a field that belongs to a DIFFERENT approval category (outletType = Retail/Shops)
    // It must be filtered out; only productionCategory/workerCountRange (Manufacturing) should remain.
    const draft = await createF10Draft(
      fixture.ownerAgent,
      fixture.business._id.toString(),
      fixture.approval._id.toString(),
      {
        productionCategory: 'Light manufacturing',
        workerCountRange: '11-50',
        outletType: 'Single shop', // belongs to Retail/Shops, must be filtered
      },
    );
    const formValues = draft.body.application.applicationDetails.formValues;
    assert.equal(formValues.productionCategory, 'Light manufacturing', 'productionCategory preserved');
    assert.equal(formValues.workerCountRange, '11-50', 'workerCountRange preserved');
    assert.equal(formValues.outletType, undefined, 'outletType (other approval) filtered out');

    await submitF10Application(fixture.ownerAgent, draft.body.application.applicationId, fixture.approval.requiredDocuments || []);
    const assigned = await assignAndApproveF10(fixture.adminAgent, fixture.officerAgent, draft.body.application.applicationId, fixture.officer._id.toString());
    assert.equal(assigned.body.application.status, 'approved');

    const { default: ComplianceRecord } = await import('../models/ComplianceRecord.js');
    const record = await ComplianceRecord.findOne({ business: fixture.business._id, approval: fixture.approval._id });
    assert.ok(record, 'compliance record created');
    assert.equal(record.approvalName, fixture.approval.approvalName);
    assert.equal(record.businessName, fixture.business.businessName);
  } finally {
    await cleanupQaFixture(fixture);
  }
});

test('F-10 application using approval B stores only approval B fields (Retail/Shops)', async () => {
  const tag = `${Date.now().toString(36)}f10b`;
  const fixture = await createQaFixture(tag, {
    businessCategory: 'Retail/Shops',
    approvalCategories: ['Retail/Shops'],
  });
  try {
    const draft = await createF10Draft(
      fixture.ownerAgent,
      fixture.business._id.toString(),
      fixture.approval._id.toString(),
      {
        outletType: 'Single shop',
        productionCategory: 'Light manufacturing', // belongs to Manufacturing, must be filtered
      },
    );
    const formValues = draft.body.application.applicationDetails.formValues;
    assert.equal(formValues.outletType, 'Single shop', 'outletType preserved');
    assert.equal(formValues.productionCategory, undefined, 'productionCategory (other approval) filtered out');

    await submitF10Application(fixture.ownerAgent, draft.body.application.applicationId, fixture.approval.requiredDocuments || []);
    const assigned = await assignAndApproveF10(fixture.adminAgent, fixture.officerAgent, draft.body.application.applicationId, fixture.officer._id.toString());
    assert.equal(assigned.body.application.status, 'approved');
  } finally {
    await cleanupQaFixture(fixture);
  }
});

test('F-10 different field types (select + textarea) are stored correctly', async () => {
  const tag = `${Date.now().toString(36)}f10types`;
  const fixture = await createQaFixture(tag, {
    businessCategory: 'Restaurant/Food',
    approvalCategories: ['Restaurant/Food'],
  });
  try {
    const draft = await createF10Draft(
      fixture.ownerAgent,
      fixture.business._id.toString(),
      fixture.approval._id.toString(),
      {
        foodActivityType: 'Retail / service',
        premisesType: 'Leased premises',
      },
    );
    const formValues = draft.body.application.applicationDetails.formValues;
    assert.equal(formValues.foodActivityType, 'Retail / service', 'select field stored');
    assert.equal(formValues.premisesType, 'Leased premises', 'select field stored');
    assert.equal(formValues.operationalNotes, 'Test operational notes for field mapping.', 'textarea field stored');

    await submitF10Application(fixture.ownerAgent, draft.body.application.applicationId, fixture.approval.requiredDocuments || []);
    await assignAndApproveF10(fixture.adminAgent, fixture.officerAgent, draft.body.application.applicationId, fixture.officer._id.toString());

    const { default: ComplianceRecord } = await import('../models/ComplianceRecord.js');
    const record = await ComplianceRecord.findOne({ business: fixture.business._id, approval: fixture.approval._id });
    assert.ok(record, 'compliance record created with select fields');
  } finally {
    await cleanupQaFixture(fixture);
  }
});

test('F-10 required approval fields missing on submit returns 400', async () => {
  const tag = `${Date.now().toString(36)}f10required`;
  const fixture = await createQaFixture(tag, {
    businessCategory: 'Retail/Shops',
    approvalCategories: ['Retail/Shops'],
  });
  try {
    // Omit outletType (required for Retail/Shops)
    const draft = await createF10Draft(
      fixture.ownerAgent,
      fixture.business._id.toString(),
      fixture.approval._id.toString(),
      {}, // no outletType
    );
    assert.equal(draft.body.application.status, 'draft');

    const upload = await fixture.ownerAgent
      .post(`/api/applications/${draft.body.application.applicationId}/documents`)
      .field('slotId', 'f10-0')
      .field('slotLabel', fixture.approval.requiredDocuments[0])
      .field('documentType', 'Supporting Document')
      .attach('files', PDF_BUFFER, { filename: 'f10.pdf', contentType: 'application/pdf' })
      .expect(201);

    const res = await fixture.ownerAgent
      .post(`/api/applications/${draft.body.application.applicationId}/submit`);
    assert.equal(res.status, 400, 'submit should reject missing required approval field');
    assert.match(res.body.message || '', /outlet|required|approval details/i, `expected approval field validation error, got: ${JSON.stringify(res.body)}`);
  } finally {
    await cleanupQaFixture(fixture);
  }
});

test('F-10 editing a permitted draft preserves and updates field data', async () => {
  const tag = `${Date.now().toString(36)}f10edit`;
  const fixture = await createQaFixture(tag, {
    businessCategory: 'IT/IT Services',
    approvalCategories: ['IT/IT Services'],
  });
  try {
    const draft = await createF10Draft(
      fixture.ownerAgent,
      fixture.business._id.toString(),
      fixture.approval._id.toString(),
      { serviceMode: 'Office-based' },
    );
    const applicationId = draft.body.application.applicationId;
    assert.equal(draft.body.application.applicationDetails.formValues.serviceMode, 'Office-based');

    // Edit the draft, changing the approval-specific field
    const updated = await fixture.ownerAgent
      .put(`/api/applications/${applicationId}`)
      .send({
        formValues: {
          applicationPurpose: 'New approval / registration',
          operationalNotes: 'Updated operational notes.',
          serviceMode: 'Remote / hybrid',
        },
      })
      .expect(200);
    assert.equal(updated.body.application.applicationDetails.formValues.serviceMode, 'Remote / hybrid', 'serviceMode updated on edit');
    assert.equal(updated.body.application.applicationDetails.formValues.operationalNotes, 'Updated operational notes.', 'operationalNotes updated on edit');

    // Verify original applicant data is preserved
    assert.equal(updated.body.application.applicationDetails.applicant.fullName, 'Test Owner', 'applicant name preserved');
  } finally {
    await cleanupQaFixture(fixture);
  }
});

test('F-10 backend filters incorrect/cross-approval fields on submission', async () => {
  const tag = `${Date.now().toString(36)}f10filter`;
  const fixture = await createQaFixture(tag, {
    businessCategory: 'Startup/Small Business',
    approvalCategories: ['Startup/Small Business'],
  });
  try {
    // Send fields from multiple different approval categories; only businessStage (Startup/Small Business) should remain.
    const draft = await createF10Draft(
      fixture.ownerAgent,
      fixture.business._id.toString(),
      fixture.approval._id.toString(),
      {
        businessStage: 'Early revenue',
        foodActivityType: 'Retail / service',   // Restaurant/Food
        outletType: 'Single shop',              // Retail/Shops
        serviceMode: 'Office-based',            // IT/IT Services
      },
    );
    const formValues = draft.body.application.applicationDetails.formValues;
    assert.equal(formValues.businessStage, 'Early revenue', 'own field preserved');
    assert.equal(formValues.foodActivityType, undefined, 'cross-approval field filtered');
    assert.equal(formValues.outletType, undefined, 'cross-approval field filtered');
    assert.equal(formValues.serviceMode, undefined, 'cross-approval field filtered');

    await submitF10Application(fixture.ownerAgent, draft.body.application.applicationId, fixture.approval.requiredDocuments || []);
    await assignAndApproveF10(fixture.adminAgent, fixture.officerAgent, draft.body.application.applicationId, fixture.officer._id.toString());
  } finally {
    await cleanupQaFixture(fixture);
  }
});

test('F-10 application data preservation across draft edit does not leak fields', async () => {
  const tag = `${Date.now().toString(36)}f10preserve`;
  const fixture = await createQaFixture(tag, {
    businessCategory: 'Manufacturing',
    approvalCategories: ['Manufacturing'],
  });
  try {
    const draft = await createF10Draft(
      fixture.ownerAgent,
      fixture.business._id.toString(),
      fixture.approval._id.toString(),
      { productionCategory: 'Light manufacturing', workerCountRange: '1-10' },
    );
    const applicationId = draft.body.application.applicationId;

    // Edit draft: update one field, the other should be preserved
    const updated = await fixture.ownerAgent
      .put(`/api/applications/${applicationId}`)
      .send({
        formValues: {
          applicationPurpose: 'New approval / registration',
          operationalNotes: 'Edited notes.',
          productionCategory: 'Assembly / packaging',
          // workerCountRange intentionally omitted in this update payload
        },
      })
      .expect(200);
    assert.equal(updated.body.application.applicationDetails.formValues.productionCategory, 'Assembly / packaging', 'updated field preserved');
    assert.equal(updated.body.application.applicationDetails.formValues.workerCountRange, '1-10', 'omitted field preserved from original draft');
  } finally {
    await cleanupQaFixture(fixture);
  }
});

test('F-09: owner can fetch a deactivated approval only via their matching compliance record', async () => {
  const { default: ComplianceRecord } = await import('../models/ComplianceRecord.js');
  const tag = `${Date.now().toString(36)}f09fetch`;
  const ownerFixture = await createQaFixture(`${tag}a`);
  const otherFixture = await createQaFixture(`${tag}b`);
  try {
    const firstId = await createQaSubmittedApplication(ownerFixture);
    await ownerFixture.officerAgent
      .patch(`/api/officer/applications/${firstId}/status`)
      .send({ status: 'approved' })
      .expect(200);
    const record = await ComplianceRecord.findOne({
      business: ownerFixture.business._id,
      approval: ownerFixture.approval._id,
    });
    assert.ok(record);

    await ownerFixture.adminAgent
      .delete(`/api/admin/approvals/${ownerFixture.approval._id.toString()}`)
      .expect(200);

    // Without complianceRecordId, deactivated approval stays hidden from business owners.
    await ownerFixture.ownerAgent
      .get(`/api/approvals/${ownerFixture.approval._id.toString()}`)
      .expect(404);

    // Another business owner cannot use the owner's complianceRecordId to fetch it.
    await otherFixture.ownerAgent
      .get(`/api/approvals/${ownerFixture.approval._id.toString()}?complianceRecordId=${record._id.toString()}`)
      .expect(404);

    // The owning business can fetch the deactivated approval for renewal prefill.
    const allowed = await ownerFixture.ownerAgent
      .get(`/api/approvals/${ownerFixture.approval._id.toString()}?complianceRecordId=${record._id.toString()}`)
      .expect(200);
    assert.equal(allowed.body.approval.id, ownerFixture.approval._id.toString());
    assert.equal(allowed.body.approval.status, 'inactive');
  } finally {
    await cleanupQaFixture(ownerFixture);
    await cleanupQaFixture(otherFixture);
  }
});

test('F-11: submit rejects when business category changed to mismatch approval after draft creation', async () => {
  const { default: Business } = await import('../models/Business.js');
  const tag = `${Date.now().toString(36)}f11cat`;
  const fixture = await createQaFixture(tag, {
    businessCategory: 'Manufacturing',
    approvalCategories: ['Manufacturing'],
  });
  try {
    const draft = await createF10Draft(
      fixture.ownerAgent,
      fixture.business._id.toString(),
      fixture.approval._id.toString(),
      { productionCategory: 'Light manufacturing', workerCountRange: '1-10' },
    );
    const applicationId = draft.body.application.applicationId;
    const reqDocs = fixture.approval.requiredDocuments || [];
    for (const label of reqDocs) {
      await fixture.ownerAgent
        .post(`/api/applications/${applicationId}/documents`)
        .field('slotId', `slot-${label.toLowerCase().replace(/\s+/g, '-')}`)
        .field('slotLabel', label)
        .field('documentType', 'Supporting Document')
        .attach('files', PDF_BUFFER, 'doc.pdf')
        .expect(201);
    }

    await Business.findByIdAndUpdate(fixture.business._id, { category: 'Retail/Shops' });

    const submitRes = await fixture.ownerAgent
      .post(`/api/applications/${applicationId}/submit`)
      .expect(400);
    assert.match(submitRes.body.message, /business category/i);
  } finally {
    await cleanupQaFixture(fixture);
  }
});

test('F-34: officer portal endpoint never exposes legacy assigned drafts via status filter', async () => {
  const tag = `${Date.now().toString(36)}f34off`;
  const fixture = await createQaFixture(tag);
  try {
    const draft = await fixture.ownerAgent
      .post('/api/applications')
      .send({
        businessId: fixture.business._id.toString(),
        approvalId: fixture.approval._id.toString(),
        formValues: { applicationPurpose: 'New approval / registration' },
      })
      .expect(201);
    const draftId = draft.body.application.applicationId;
    fixture.applicationIds.push(draftId);
    await Application.findByIdAndUpdate(draftId, { assignedOfficer: fixture.officer._id });

    const filtered = await fixture.officerAgent.get('/api/officer/applications?status=draft').expect(200);
    assert.equal(filtered.body.applications.length, 0);
    assert.equal(filtered.body.total, 0);

    const unfiltered = await fixture.officerAgent.get('/api/officer/applications').expect(200);
    assert.equal(unfiltered.body.applications.some((item) => item.applicationId === draftId), false);
  } finally {
    await cleanupQaFixture(fixture);
  }
});

test('F-35: concurrent submitApplication requests transition once without duplicates', async () => {
  const tag = `${Date.now().toString(36)}f35sub`;
  const fixture = await createQaFixture(tag, {
    businessCategory: 'Manufacturing',
    approvalCategories: ['Manufacturing'],
  });
  try {
    const draft = await createF10Draft(
      fixture.ownerAgent,
      fixture.business._id.toString(),
      fixture.approval._id.toString(),
      { productionCategory: 'Light manufacturing', workerCountRange: '1-10' },
    );
    const applicationId = draft.body.application.applicationId;
    for (const label of fixture.approval.requiredDocuments || []) {
      await fixture.ownerAgent
        .post(`/api/applications/${applicationId}/documents`)
        .field('slotId', `slot-${label.toLowerCase().replace(/\s+/g, '-')}`)
        .field('slotLabel', label)
        .field('documentType', 'Supporting Document')
        .attach('files', PDF_BUFFER, 'doc.pdf')
        .expect(201);
    }

    const [resA, resB] = await Promise.all([
      fixture.ownerAgent.post(`/api/applications/${applicationId}/submit`),
      fixture.ownerAgent.post(`/api/applications/${applicationId}/submit`),
    ]);
    const statuses = [resA.status, resB.status].sort((a, b) => a - b);
    assert.deepEqual(statuses, [200, 409]);

    const saved = await Application.findById(applicationId);
    const submittedHistory = saved.statusHistory.filter((entry) => entry.status === 'Submitted');
    assert.equal(submittedHistory.length, 1);
  } finally {
    await cleanupQaFixture(fixture);
  }
});

test('F-35: concurrent officer status transitions apply once without duplicates', async () => {
  const tag = `${Date.now().toString(36)}f35off`;
  const fixture = await createQaFixture(tag);
  try {
    const appId = await createQaSubmittedApplication(fixture);
    const [resA, resB] = await Promise.all([
      fixture.officerAgent.patch(`/api/officer/applications/${appId}/status`).send({ status: 'approved' }),
      fixture.officerAgent.patch(`/api/officer/applications/${appId}/status`).send({ status: 'approved' }),
    ]);
    const statuses = [resA.status, resB.status].sort((a, b) => a - b);
    assert.equal(statuses[0], 200);
    assert.ok([400, 409].includes(statuses[1]), `Expected 400 or 409 for losing concurrent request, got ${statuses[1]}`);

    const saved = await Application.findById(appId);
    const approvedHistory = saved.statusHistory.filter((entry) => entry.status === 'Approved');
    assert.equal(approvedHistory.length, 1);
  } finally {
    await cleanupQaFixture(fixture);
  }
});

test('officer dashboard returns accurate role-scoped stats and rejects non-officers', async () => {
  const tag = `${Date.now().toString(36)}offdash`;
  const fixture = await createQaFixture(tag);
  try {
    const appId = await createQaSubmittedApplication(fixture);
    await fixture.ownerAgent.get('/api/officer/dashboard').expect(403);
    await fixture.adminAgent.get('/api/officer/dashboard').expect(403);

    const beforeRes = await fixture.officerAgent.get('/api/officer/dashboard').expect(200);
    assert.equal(beforeRes.body.stats.assigned, 1);
    assert.equal(beforeRes.body.stats.pending, 1);
    assert.equal(beforeRes.body.stats.approved, 0);

    await fixture.officerAgent
      .patch(`/api/officer/applications/${appId}/status`)
      .send({ status: 'approved' })
      .expect(200);

    const afterRes = await fixture.officerAgent.get('/api/officer/dashboard').expect(200);
    assert.equal(afterRes.body.stats.assigned, 1);
    assert.equal(afterRes.body.stats.pending, 0);
    assert.equal(afterRes.body.stats.approved, 1);
  } finally {
    await cleanupQaFixture(fixture);
  }
});

test('D-03: health endpoint returns 503 degraded when database readyState is not connected', async () => {
  const descriptor = Object.getOwnPropertyDescriptor(mongoose.connection, 'readyState');
  Object.defineProperty(mongoose.connection, 'readyState', {
    configurable: true,
    get: () => 0,
  });
  try {
    const response = await request(app).get('/api/health').expect(503);
    assert.equal(response.body.status, 'degraded');
    assert.equal(response.body.database, 'disconnected');
  } finally {
    if (descriptor) Object.defineProperty(mongoose.connection, 'readyState', descriptor);
    else delete mongoose.connection.readyState;
  }
});

test('departments include dependency counts that include drafts hidden from application listings', async () => {
  const tag = `${Date.now().toString(36)}depcount`;
  const fixture = await createQaFixture(tag);
  try {
    const initial = await fixture.adminAgent.get('/api/admin/departments').expect(200);
    const initialDepartment = initial.body.departments.find((item) => item.id === fixture.department._id.toString());
    assert.ok(initialDepartment);
    assert.deepEqual(initialDepartment.dependencyCounts, {
      approvals: 1,
      applications: 0,
      officers: 1,
      workflows: 0,
    });

    const draft = await fixture.ownerAgent
      .post('/api/applications')
      .send({
        businessId: fixture.business._id.toString(),
        approvalId: fixture.approval._id.toString(),
        formValues: { applicationPurpose: 'New approval / registration' },
      })
      .expect(201);
    fixture.applicationIds.push(draft.body.application.applicationId);

    const afterDraft = await fixture.adminAgent.get('/api/admin/departments').expect(200);
    const updatedDepartment = afterDraft.body.departments.find((item) => item.id === fixture.department._id.toString());
    assert.equal(updatedDepartment.dependencyCounts.applications, 1);
  } finally {
    await cleanupQaFixture(fixture);
  }
});

test('admin application status filters cannot expose draft applications', async () => {
  const tag = `${Date.now().toString(36)}adminDraft`;
  const fixture = await createQaFixture(tag);
  try {
    const draft = await fixture.ownerAgent
      .post('/api/applications')
      .send({
        businessId: fixture.business._id.toString(),
        approvalId: fixture.approval._id.toString(),
        formValues: { applicationPurpose: 'New approval / registration' },
      })
      .expect(201);
    const draftId = draft.body.application.applicationId;
    fixture.applicationIds.push(draftId);

    for (const status of ['draft', 'Draft']) {
      const adminList = await fixture.adminAgent
        .get('/api/admin/applications')
        .query({ status, limit: 500 })
        .expect(200);
      assert.equal(adminList.body.total, 0);
      assert.equal(adminList.body.applications.some((item) => item.applicationId === draftId), false);

      const genericList = await fixture.adminAgent
        .get('/api/applications')
        .query({ status, limit: 500 })
        .expect(200);
      assert.equal(genericList.body.total, 0);
      assert.equal(genericList.body.applications.some((item) => item.applicationId === draftId), false);
    }

    const unfiltered = await fixture.adminAgent.get('/api/admin/applications').query({ limit: 500 }).expect(200);
    assert.equal(unfiltered.body.applications.some((item) => item.applicationId === draftId), false);
  } finally {
    await cleanupQaFixture(fixture);
  }
});

test('department officer removal validation does not partially mutate officer assignments', async () => {
  const { default: Department } = await import('../models/Department.js');
  const tag = `${Date.now().toString(36)}depsync`;
  const departmentOne = await Department.create({
    departmentName: `Partial Write Dept One ${tag}`,
    status: 'active',
  });
  const departmentTwo = await Department.create({
    departmentName: `Partial Write Dept Two ${tag}`,
    status: 'active',
  });
  const officerOne = await User.create({
    name: `Partial Write Officer One ${tag}`,
    email: `partial.officer.one.${tag}@test.local`,
    password: 'Officer@12345',
    role: 'officer',
    accountStatus: 'active',
    department: departmentOne._id,
  });
  const officerTwo = await User.create({
    name: `Partial Write Officer Two ${tag}`,
    email: `partial.officer.two.${tag}@test.local`,
    password: 'Officer@12345',
    role: 'officer',
    accountStatus: 'active',
    department: departmentTwo._id,
  });
  departmentOne.assignedOfficers = [officerOne._id];
  departmentTwo.assignedOfficers = [officerTwo._id];
  await Promise.all([departmentOne.save(), departmentTwo.save()]);

  try {
    const adminAgent = request.agent(app);
    await adminAgent
      .post('/api/auth/login')
      .send({ email: 'admin@test.local', password: 'Admin@12345' })
      .expect(200);
    const response = await adminAgent
      .put(`/api/admin/departments/${departmentOne._id}`)
      .send({ officerIds: [officerTwo._id.toString()] })
      .expect(400);
    assert.match(response.body.message, /Deactivate or reassign active officers/i);

    const [freshOne, freshTwo, freshOfficerOne, freshOfficerTwo] = await Promise.all([
      Department.findById(departmentOne._id),
      Department.findById(departmentTwo._id),
      User.findById(officerOne._id),
      User.findById(officerTwo._id),
    ]);
    assert.deepEqual(freshOne.assignedOfficers.map((id) => id.toString()), [officerOne._id.toString()]);
    assert.deepEqual(freshTwo.assignedOfficers.map((id) => id.toString()), [officerTwo._id.toString()]);
    assert.equal(freshOfficerOne.department.toString(), departmentOne._id.toString());
    assert.equal(freshOfficerTwo.department.toString(), departmentTwo._id.toString());
  } finally {
    await AuditLog.deleteMany({
      performedBy: state.admin._id,
      targetId: { $in: [departmentOne._id.toString(), departmentTwo._id.toString()] },
    });
    await User.deleteMany({ _id: { $in: [officerOne._id, officerTwo._id] } });
    await Department.deleteMany({ _id: { $in: [departmentOne._id, departmentTwo._id] } });
  }
});

test('internal note department snapshot persists after officer moves departments', async () => {
  const { default: Department } = await import('../models/Department.js');
  const tag = `${Date.now().toString(36)}notesnap`;
  const fixture = await createQaFixture(tag);
  let targetDepartment;
  try {
    const applicationId = await createQaSubmittedApplication(fixture);

    const firstNote = `SNAPSHOT_NOTE_ONE_${tag}`;
    const created = await fixture.officerAgent
      .post(`/api/officer/applications/${applicationId}/notes`)
      .send({ text: firstNote })
      .expect(201);
    const createdNote = created.body.application.officerNotes.find((note) => note.text === firstNote);
    assert.ok(createdNote);
    assert.equal(createdNote.department, fixture.department.departmentName);

    targetDepartment = await Department.create({
      departmentName: `QA Target Dept ${tag}`,
      status: 'active',
    });
    await fixture.adminAgent
      .patch(`/api/admin/users/${fixture.officer._id}`)
      .send({ department: targetDepartment._id.toString() })
      .expect(200);

    // The earlier note must keep the department as it was when the note was written.
    const adminViewBefore = await fixture.adminAgent
      .get(`/api/admin/applications/${applicationId}`)
      .expect(200);
    const firstSerialized = adminViewBefore.body.application.officerNotes.find((note) => note.text === firstNote);
    assert.ok(firstSerialized);
    assert.equal(firstSerialized.department, fixture.department.departmentName);

    // New notes capture the officer's new department independently.
    const secondNote = `SNAPSHOT_NOTE_TWO_${tag}`;
    const createdSecond = await fixture.officerAgent
      .post(`/api/officer/applications/${applicationId}/notes`)
      .send({ text: secondNote })
      .expect(201);
    const secondSerialized = createdSecond.body.application.officerNotes.find((note) => note.text === secondNote);
    assert.ok(secondSerialized);
    assert.equal(secondSerialized.department, targetDepartment.departmentName);

    // Internal notes added with a status update also capture the snapshot.
    const statusNote = `SNAPSHOT_STATUS_NOTE_${tag}`;
    await fixture.officerAgent
      .patch(`/api/officer/applications/${applicationId}/status`)
      .send({ status: 'Under Review', internalNote: statusNote })
      .expect(200);

    const raw = await Application.findById(applicationId);
    assert.equal(
      raw.officerNotes.find((note) => note.text === firstNote).officerDepartment,
      fixture.department.departmentName,
    );
    assert.equal(
      raw.officerNotes.find((note) => note.text === secondNote).officerDepartment,
      targetDepartment.departmentName,
    );
    assert.equal(
      raw.officerNotes.find((note) => note.text === statusNote).officerDepartment,
      targetDepartment.departmentName,
    );

    // Both the admin and officer serialized views return the stored snapshots.
    const adminViewAfter = await fixture.adminAgent
      .get(`/api/admin/applications/${applicationId}`)
      .expect(200);
    const adminNotes = adminViewAfter.body.application.officerNotes;
    assert.equal(adminNotes.find((note) => note.text === firstNote).department, fixture.department.departmentName);
    assert.equal(adminNotes.find((note) => note.text === secondNote).department, targetDepartment.departmentName);
    assert.equal(adminNotes.find((note) => note.text === statusNote).department, targetDepartment.departmentName);

    const officerView = await fixture.officerAgent
      .get(`/api/officer/applications/${applicationId}`)
      .expect(200);
    const officerNotes = officerView.body.application.officerNotes;
    assert.equal(officerNotes.find((note) => note.text === firstNote).department, fixture.department.departmentName);
    assert.equal(officerNotes.find((note) => note.text === secondNote).department, targetDepartment.departmentName);
  } finally {
    if (targetDepartment) {
      await Department.deleteOne({ _id: targetDepartment._id });
    }
    await cleanupQaFixture(fixture);
  }
});

test('multi-file upload rolls back partial records and files when a later file write fails', async () => {
  const { default: Document } = await import('../models/Document.js');
  const tag = `${Date.now().toString(36)}uploadrollback`;
  const fixture = await createQaFixture(tag);
  const originalCreate = Document.create;
  try {
    const draft = await fixture.ownerAgent
      .post('/api/applications')
      .send({
        businessId: fixture.business._id.toString(),
        approvalId: fixture.approval._id.toString(),
        applicant: {
          fullName: fixture.owner.name,
          email: fixture.owner.email,
          phone: '+91 9000000011',
          designation: 'Owner',
          idType: 'PAN (demo)',
          idNumber: 'ABCDE1234F',
          correspondenceAddress: '101 QA Street, Pune 411001',
        },
        formValues: {
          applicationPurpose: 'New approval / registration',
          outletType: 'Single shop',
          operationalNotes: 'Upload rollback regression fixture application.',
        },
      })
      .expect(201);
    const applicationId = draft.body.application.applicationId;
    fixture.applicationIds.push(applicationId);

    const filesBefore = new Set(fs.existsSync(uploadDir) ? fs.readdirSync(uploadDir) : []);
    let createCalls = 0;
    Document.create = function failSecondCreate(...args) {
      createCalls += 1;
      if (createCalls === 2) throw new Error('Simulated mid-loop upload failure');
      return originalCreate.apply(Document, args);
    };

    const response = await fixture.ownerAgent
      .post(`/api/applications/${applicationId}/documents`)
      .field('slotId', 'rollback-slot')
      .field('slotLabel', fixture.approval.requiredDocuments[0])
      .field('documentType', 'Supporting Document')
      .attach('files', PDF_BUFFER, { filename: 'rollback-1.pdf', contentType: 'application/pdf' })
      .attach('files', PDF_BUFFER, { filename: 'rollback-2.pdf', contentType: 'application/pdf' });

    assert.equal(response.status, 500);
    assert.equal(createCalls, 2, 'Second file creation should have been attempted');

    const remainingDocs = await Document.find({ application: applicationId });
    assert.equal(remainingDocs.length, 0, 'Partial document records must be removed');
    const freshApplication = await Application.findById(applicationId);
    assert.equal(freshApplication.documents.length, 0, 'Partial document references must be pulled from the application');
    const filesAfter = fs.existsSync(uploadDir) ? fs.readdirSync(uploadDir) : [];
    const newFiles = filesAfter.filter((file) => !filesBefore.has(file));
    assert.deepEqual(newFiles, [], 'Files from the failed upload must be removed');
  } finally {
    Document.create = originalCreate;
    await cleanupQaFixture(fixture);
  }
});

test('F-16: server pagination, search, summary, and officer priority work beyond 500 applications', async () => {
  const tag = `${Date.now().toString(36)}f16scale`;
  const fixture = await createQaFixture(tag);
  const now = Date.now();
  const DAY = 24 * 60 * 60 * 1000;
  const bulkDocs = [];
  try {
    for (let index = 0; index < 520; index += 1) {
      let submittedAt;
      if (index < 10) submittedAt = new Date(now - (6 * DAY));
      else if (index < 20) submittedAt = new Date(now);
      else submittedAt = new Date(now - (3 * DAY));
      bulkDocs.push({
        applicationNumber: `BF-F16-${tag.toUpperCase()}-${index}`,
        business: fixture.business._id,
        submittedBy: fixture.owner._id,
        approval: fixture.approval._id,
        approvalName: fixture.approval.approvalName,
        department: fixture.department._id,
        assignedOfficer: fixture.officer._id,
        status: 'Submitted',
        submittedAt,
        createdAt: submittedAt,
        updatedAt: submittedAt,
        applicationDetails: { applicant: {}, formValues: {}, complianceRecordId: '' },
      });
    }
    bulkDocs.push({
      applicationNumber: `BF-F16-${tag.toUpperCase()}-DRAFT`,
      business: fixture.business._id,
      submittedBy: fixture.owner._id,
      approval: fixture.approval._id,
      approvalName: fixture.approval.approvalName,
      department: fixture.department._id,
      assignedOfficer: null,
      status: 'Draft',
      submittedAt: null,
      createdAt: new Date(now),
      updatedAt: new Date(now),
      applicationDetails: { applicant: {}, formValues: {}, complianceRecordId: '' },
    });
    await Application.insertMany(bulkDocs);

    // Business owner server-side pagination and search across 520 submitted + 1 draft.
    const ownerFirstPage = await fixture.ownerAgent
      .get('/api/applications?status=submitted&limit=25&page=1')
      .expect(200);
    assert.equal(ownerFirstPage.body.total, 520);
    assert.equal(ownerFirstPage.body.applications.length, 25);
    assert.equal(ownerFirstPage.body.pages, 21);

    const ownerLastPage = await fixture.ownerAgent
      .get('/api/applications?status=submitted&limit=25&page=21')
      .expect(200);
    assert.equal(ownerLastPage.body.applications.length, 20);

    const ownerSearch = await fixture.ownerAgent
      .get(`/api/applications?search=${encodeURIComponent(`BF-F16-${tag.toUpperCase()}-519`)}`)
      .expect(200);
    assert.equal(ownerSearch.body.total, 1);
    assert.equal(ownerSearch.body.applications[0].id, `BF-F16-${tag.toUpperCase()}-519`);

    const ownerSummary = await fixture.ownerAgent.get('/api/applications/summary').expect(200);
    assert.equal(ownerSummary.body.total, 521);
    assert.equal(ownerSummary.body.byStatus.submitted, 520);
    assert.equal(ownerSummary.body.byStatus.draft, 1);

    // Admin paginated department filter and non-draft summary.
    const adminFirstPage = await fixture.adminAgent
      .get(`/api/admin/applications?department=${fixture.department._id}&limit=25&page=1`)
      .expect(200);
    assert.equal(adminFirstPage.body.total, 520);
    assert.equal(adminFirstPage.body.applications.length, 25);
    assert.equal(adminFirstPage.body.pages, 21);

    const adminSummary = await fixture.adminAgent.get('/api/applications/summary').expect(200);
    const expectedAdminTotal = await Application.countDocuments({ status: { $ne: 'Draft' } });
    assert.equal(adminSummary.body.total, expectedAdminTotal);

    // Officer queue pagination, priority filtering and urgency sorting over >500 records.
    const officerFirstPage = await fixture.officerAgent
      .get('/api/officer/applications?limit=25&page=1&sortBy=urgency')
      .expect(200);
    assert.equal(officerFirstPage.body.total, 520);
    assert.equal(officerFirstPage.body.applications.length, 25);
    assert.equal(officerFirstPage.body.pages, 21);
    assert.ok(
      Date.parse(officerFirstPage.body.applications[0].submittedAt) <= now - (5 * DAY),
      'Urgency ordering should put overdue applications first',
    );

    const highPriority = await fixture.officerAgent
      .get('/api/officer/applications?limit=5&priority=high')
      .expect(200);
    assert.equal(highPriority.body.total, 10);
    const mediumPriority = await fixture.officerAgent
      .get('/api/officer/applications?limit=5&priority=medium')
      .expect(200);
    assert.equal(mediumPriority.body.total, 500);
    const normalPriority = await fixture.officerAgent
      .get('/api/officer/applications?limit=5&priority=normal')
      .expect(200);
    assert.equal(normalPriority.body.total, 10);

    const officerSummary = await fixture.officerAgent.get('/api/applications/summary').expect(200);
    assert.equal(officerSummary.body.total, 520);
  } finally {
    await Application.deleteMany({ business: fixture.business._id });
    await cleanupQaFixture(fixture);
  }
});
