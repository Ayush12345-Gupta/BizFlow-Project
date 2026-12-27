import 'dotenv/config';
import mongoose from 'mongoose';
import connectDB from '../config/db.js';
import User from '../models/User.js';
import Department from '../models/Department.js';
import ApprovalCatalogue from '../models/ApprovalCatalogue.js';
import Setting from '../models/Setting.js';
import { DEFAULT_BUSINESS_CATEGORIES, DEFAULT_ADMIN_SETTINGS } from '../utils/statusMaps.js';
import { logAudit } from '../services/auditService.js';
import { validateEnv } from '../config/env.js';

const DEMO_DEPARTMENTS = [
  ['Food & Drug Administration (Demo)', 'Sample food approval routing. DEMO DATA only.'],
  ['Labour Department (Demo)', 'Sample workplace and establishment routing. DEMO DATA only.'],
  ['Municipal Corporation / Local Body (Demo)', 'Sample local permission routing. DEMO DATA only.'],
  ['Industrial Safety & Health Directorate (Demo)', 'Sample industrial review routing. DEMO DATA only.'],
  ['Local Fire Services (Demo)', 'Sample fire-safety review routing. DEMO DATA only.'],
  ['Maharashtra Pollution Control Board (Demo)', 'Sample environmental review routing. DEMO DATA only.'],
  ['District Industries Centre (Demo)', 'Sample business support information routing. DEMO DATA only.'],
  ['State Tax Department (Demo)', 'Sample tax enquiry routing. DEMO DATA only.'],
  ['Business Approvals (Demo)', 'General sample application review. DEMO DATA only.'],
];

const DEMO_APPROVALS = [
  {
    approvalName: 'Food Business Licensing Enquiry (Demo)',
    department: 'Food & Drug Administration (Demo)',
    businessCategory: ['Restaurant/Food'],
    status: 'potential',
    shortDescription: 'DEMO DATA — Sample licensing pathway for food preparation, processing or sale activities.',
    description: 'DEMO DATA only. This sample entry is unverified and is not an official government requirement.',
    eligibility: 'Demo screening only: may be relevant to businesses preparing, processing, storing or selling food. Confirm current criteria with the relevant authority.',
    requiredDocuments: [
      'Business identity and registration details (demo)',
      'Premises address and occupancy information (demo)',
      'Food activity and product summary (demo)',
      'Premises layout or process-flow sketch (demo)',
    ],
  },
  {
    approvalName: 'Shop & Establishment Registration Enquiry (Demo)',
    department: 'Labour Department (Demo)',
    businessCategory: ['Restaurant/Food', 'Retail/Shops', 'IT/IT Services', 'Startup/Small Business'],
    status: 'potential',
    shortDescription: 'DEMO DATA — Sample discovery record for offices, shops or commercial establishments.',
    description: 'DEMO DATA only. Not an official listing or a determination of coverage.',
    eligibility: 'Demo screening only: may be relevant when a business operates a commercial workplace. Verify applicability for the specific establishment.',
    requiredDocuments: [
      'Business identity and registration details (demo)',
      'Workplace address and occupancy proof (demo)',
      'Owner or authorised representative details (demo)',
      'Employee and operating-hours information (demo)',
    ],
  },
  {
    approvalName: 'Local Trade Permission Enquiry (Demo)',
    department: 'Municipal Corporation / Local Body (Demo)',
    businessCategory: ['Restaurant/Food', 'Retail/Shops', 'Other'],
    status: 'verify',
    shortDescription: 'DEMO DATA — Sample route for checking local permissions linked to a business activity.',
    description: 'DEMO DATA only. Local requirements differ by municipal area, premises and activity.',
    eligibility: 'Demo screening only: a local permission may be relevant for certain premises or activities. Check rules for the exact address.',
    requiredDocuments: [
      'Business registration and owner details (demo)',
      'Premises address and occupancy proof (demo)',
      'Description of business activity (demo)',
      'Premises layout or site details (demo)',
    ],
  },
  {
    approvalName: 'Factory Operations Licence Screening (Demo)',
    department: 'Industrial Safety & Health Directorate (Demo)',
    businessCategory: ['Manufacturing'],
    status: 'verify',
    shortDescription: 'DEMO DATA — Sample screening entry for manufacturing workplace approvals.',
    description: 'DEMO DATA only. Does not confirm whether a particular unit requires a licence.',
    eligibility: 'Demo screening only: may be relevant to some manufacturing premises depending on processes, workforce and site characteristics.',
    requiredDocuments: [
      'Site plan and building layout (demo)',
      'Manufacturing process and machinery summary (demo)',
      'Workforce and shift details (demo)',
      'Occupancy or building-use information (demo)',
    ],
  },
  {
    approvalName: 'Fire Safety Approval Enquiry (Demo)',
    department: 'Local Fire Services (Demo)',
    businessCategory: ['Manufacturing', 'Restaurant/Food', 'Retail/Shops'],
    status: 'verify',
    shortDescription: 'DEMO DATA — Check whether fire-safety review could apply to the selected premises.',
    description: 'DEMO DATA only. Building use, size, occupancy and local rules affect whether review is required.',
    eligibility: 'Demo screening only: premises with particular uses or characteristics may need fire-safety review.',
    requiredDocuments: [
      'Premises floor plan and access details (demo)',
      'Building occupancy and use information (demo)',
      'Existing fire-safety equipment summary (demo)',
      'Business registration and premises address (demo)',
    ],
  },
  {
    approvalName: 'Environmental Consent Screening (Demo)',
    department: 'Maharashtra Pollution Control Board (Demo)',
    businessCategory: ['Manufacturing', 'Restaurant/Food'],
    status: 'verify',
    shortDescription: 'DEMO DATA — Sample screening entry for identifying a possible environmental review.',
    description: 'DEMO DATA only. This example is not an assessment of an actual site or process.',
    eligibility: 'Demo screening only: some activities may need environmental review based on processes, emissions, waste or scale.',
    requiredDocuments: [
      'Process flow and activity summary (demo)',
      'Site location and premises layout (demo)',
      'Water, energy and waste estimates (demo)',
      'Pollution-control measures summary (demo)',
    ],
  },
  {
    approvalName: 'MSME Support & Registration Discovery (Demo)',
    department: 'District Industries Centre (Demo)',
    businessCategory: ['Manufacturing', 'IT/IT Services', 'Startup/Small Business', 'Other'],
    status: 'information',
    shortDescription: 'DEMO DATA — Sample information route for small businesses seeking registration or support.',
    description: 'DEMO DATA only. Does not establish qualification for a registration, incentive or programme.',
    eligibility: 'Demo screening only: eligibility varies by scheme, activity, investment and current policy.',
    requiredDocuments: [
      'Business and owner identity details (demo)',
      'Business activity and incorporation information (demo)',
      'Investment or turnover summary, if requested (demo)',
      'Bank and contact details, if requested (demo)',
    ],
  },
  {
    approvalName: 'Professional Tax Registration Enquiry (Demo)',
    department: 'State Tax Department (Demo)',
    businessCategory: ['Manufacturing', 'Restaurant/Food', 'Retail/Shops', 'IT/IT Services', 'Startup/Small Business', 'Other'],
    status: 'potential',
    shortDescription: 'DEMO DATA — Sample discovery entry for checking state tax registration responsibilities.',
    description: 'DEMO DATA only. Not tax advice and does not determine liability.',
    eligibility: 'Demo screening only: obligations can depend on business structure, workforce and current state rules.',
    requiredDocuments: [
      'Business registration and constitution details (demo)',
      'Owner or authorised representative identity (demo)',
      'Business address and contact information (demo)',
      'Employer or workforce information, if applicable (demo)',
    ],
  },
];

async function seed() {
  const adminEmail = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const adminPassword = process.env.ADMIN_PASSWORD || '';
  const adminName = (process.env.ADMIN_NAME || 'BizFlow Administrator').trim();

  if (!adminEmail || !adminPassword) {
    throw new Error('Set ADMIN_EMAIL and ADMIN_PASSWORD environment variables before running the seed script.');
  }

  validateEnv();
  await connectDB();

  // Admin provisioning (idempotent).
  let admin = await User.findOne({ email: adminEmail });
  if (!admin) {
    admin = await User.create({
      name: adminName,
      email: adminEmail,
      password: adminPassword,
      role: 'admin',
      accountStatus: 'active',
      designation: 'Platform Administrator',
    });
    await logAudit({
      performedBy: admin._id,
      action: 'Initial admin account provisioned',
      targetType: 'User',
      targetId: admin._id.toString(),
      details: `Provisioned administrator ${adminEmail}.`,
    });
    console.log(`[seed] Admin account created: ${adminEmail}`);
  } else {
    let changed = false;
    if (admin.role !== 'admin') { admin.role = 'admin'; changed = true; }
    if (admin.accountStatus !== 'active') { admin.accountStatus = 'active'; changed = true; }
    if (changed) await admin.save();
    console.log(`[seed] Admin account already exists: ${adminEmail} (left unchanged)`);
  }

  // Departments (demo-labelled).
  const departmentMap = new Map();
  let createdDepartments = 0;
  for (const [departmentName, description] of DEMO_DEPARTMENTS) {
    let department = await Department.findOne({
      departmentName: new RegExp(`^${departmentName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i'),
    });
    if (!department) {
      department = await Department.create({
        departmentName,
        description,
        status: 'active',
        isDemoData: true,
      });
      createdDepartments += 1;
    }
    departmentMap.set(departmentName, department);
  }
  console.log(`[seed] Departments ensured: ${DEMO_DEPARTMENTS.length} (${createdDepartments} newly created)`);

  // Approval catalogue (demo-labelled).
  let createdApprovals = 0;
  for (const approvalData of DEMO_APPROVALS) {
    const existing = await ApprovalCatalogue.findOne({
      approvalName: new RegExp(`^${approvalData.approvalName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i'),
    });
    if (!existing) {
      const department = departmentMap.get(approvalData.department);
      await ApprovalCatalogue.create({
        ...approvalData,
        approvalName: approvalData.approvalName,
        department: department._id,
        estimatedProcessingDays: 7,
        renewalInformation: 'DEMO DATA — illustrative renewal information only.',
        isDemoData: true,
      });
      createdApprovals += 1;
    }
  }
  console.log(`[seed] Demo approval catalogue entries ensured: ${DEMO_APPROVALS.length} (${createdApprovals} newly created)`);

  // Default categories and settings (only create when absent so admin edits survive reruns).
  if (!(await Setting.findOne({ key: 'businessCategories' }))) {
    await Setting.create({ key: 'businessCategories', value: DEFAULT_BUSINESS_CATEGORIES });
  }
  if (!(await Setting.findOne({ key: 'adminSettings' }))) {
    await Setting.create({ key: 'adminSettings', value: DEFAULT_ADMIN_SETTINGS });
  }
  if (!(await Setting.findOne({ key: 'workflows' }))) {
    await Setting.create({
      key: 'workflows',
      value: [{
        id: 'workflow-standard-review',
        name: 'Standard application review (Demo)',
        category: 'All categories',
        active: true,
        stages: [
          {
            id: 'stage-intake',
            name: 'Initial review',
            department: 'Business Approvals (Demo)',
            officerId: '',
          },
          {
            id: 'stage-documents',
            name: 'Document check',
            department: 'Business Approvals (Demo)',
            officerId: '',
          },
          {
            id: 'stage-decision',
            name: 'Final review',
            department: 'Business Approvals (Demo)',
            officerId: '',
          },
        ],
        isDemo: true,
      }],
    });
  }
  console.log('[seed] Default categories, admin settings, and demo workflow ensured.');

  await mongoose.disconnect();
  console.log('[seed] Done. All demo content is clearly labelled DEMO DATA and is not official government information.');
}

seed().catch(async (error) => {
  console.error('[seed] Failed:', error.message);
  try { await mongoose.disconnect(); } catch (disconnectError) { /* ignore */ }
  process.exit(1);
});
