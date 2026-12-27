export const APPLICATION_DRAFT_STATUSES = {
  DRAFT: 'draft',
  SUBMITTED: 'submitted',
};

export const APPLICATION_STATUSES = {
  DRAFT: 'draft',
  SUBMITTED: 'submitted',
  UNDER_REVIEW: 'under-review',
  ACTION_REQUIRED: 'action-required',
  APPROVED: 'approved',
  REJECTED: 'rejected',
};

export const APPLICATION_STATUS_OPTIONS = [
  { value: APPLICATION_STATUSES.SUBMITTED, label: 'Submitted' },
  { value: APPLICATION_STATUSES.UNDER_REVIEW, label: 'Under review' },
  { value: APPLICATION_STATUSES.ACTION_REQUIRED, label: 'Correction Required' },
  { value: APPLICATION_STATUSES.APPROVED, label: 'Approved' },
  { value: APPLICATION_STATUSES.REJECTED, label: 'Rejected' },
  { value: APPLICATION_STATUSES.DRAFT, label: 'Draft' },
];

export function getApplicationStatusLabel(status) {
  return APPLICATION_STATUS_OPTIONS.find((option) => option.value === status)?.label || 'Unknown status';
}

export const APPLICATION_STEPS = [
  { id: 'details', label: 'Business & Approval' },
  { id: 'applicant', label: 'Applicant Information' },
  { id: 'documents', label: 'Required Documents' },
  { id: 'review', label: 'Review & Submit' },
];

export const APPLICANT_ID_TYPES = [
  'Aadhaar (demo)',
  'PAN (demo)',
  'Passport (demo)',
  'Driving Licence (demo)',
];

export const PURPOSE_OPTIONS = [
  'New approval / registration',
  'Renewal / continuation (demo)',
  'Amendment / update (demo)',
  'Information enquiry (demo)',
];

const DEFAULT_EXTRA_DOCS = [
  {
    id: 'supporting-note',
    label: 'Supporting note or covering letter (optional)',
    required: false,
    hint: 'Optional upload for any supporting context.',
  },
];

export function getDocumentSlotsForApproval(approval) {
  const required = (approval?.requiredDocuments || []).map((name, index) => ({
    id: `req-${approval.id}-${index}`,
    label: name,
    required: true,
    hint: approval?.isDemoData ? 'Example requirement (demo, unverified). Upload a sample file for this demo flow.' : 'Upload the file that satisfies this requirement.',
  }));

  return [...required, ...DEFAULT_EXTRA_DOCS];
}

export function getApprovalFormFields(approval, businessCategory = '') {
  const common = [
    {
      id: 'applicationPurpose',
      label: 'Application purpose',
      type: 'select',
      options: PURPOSE_OPTIONS,
      required: true,
      help: 'Select the purpose of this application.',
    },
    {
      id: 'operationalNotes',
      label: 'Business activity / scope notes',
      type: 'textarea',
      required: true,
      placeholder: 'Briefly describe the activity this approval relates to.',
      help: 'Provide context for the approval-specific review.',
    },
  ];

  const byCategory = {
    'Restaurant/Food': [
      {
        id: 'foodActivityType',
        label: 'Food activity type',
        type: 'select',
        options: ['Manufacturing / processing', 'Storage / distribution', 'Retail / service', 'Multiple activities'],
        required: true,
      },
      {
        id: 'premisesType',
        label: 'Premises type',
        type: 'select',
        options: ['Owned premises', 'Leased premises', 'Shared / co-located premises'],
        required: true,
      },
    ],
    Manufacturing: [
      {
        id: 'productionCategory',
        label: 'Production category',
        type: 'select',
        options: ['Light manufacturing', 'Assembly / packaging', 'Process manufacturing', 'Other'],
        required: true,
      },
      {
        id: 'workerCountRange',
        label: 'Approx. worker count',
        type: 'select',
        options: ['1-10', '11-50', '51-200', '200+'],
        required: true,
      },
    ],
    'Retail/Shops': [
      {
        id: 'outletType',
        label: 'Outlet type',
        type: 'select',
        options: ['Single shop', 'Multi-outlet', 'Online + physical', 'Warehouse / back office'],
        required: true,
      },
    ],
    'IT/IT Services': [
      {
        id: 'serviceMode',
        label: 'Service delivery mode',
        type: 'select',
        options: ['Office-based', 'Remote / hybrid', 'Client-site', 'Mixed'],
        required: true,
      },
    ],
    'Startup/Small Business': [
      {
        id: 'businessStage',
        label: 'Business stage',
        type: 'select',
        options: ['Pre-revenue', 'Early revenue', 'Growing', 'Established small business'],
        required: true,
      },
    ],
    Other: [
      {
        id: 'activityCategory',
        label: 'Activity category',
        type: 'text',
        required: true,
        placeholder: 'Describe the activity category',
      },
    ],
  };

  const categories = Array.isArray(approval?.categories) ? approval.categories : [];
  const normalizedBusinessCategory = String(businessCategory || '').trim().toLowerCase();
  const matchedCategory = categories.find(
    (category) => String(category || '').trim().toLowerCase() === normalizedBusinessCategory,
  );
  const category = matchedCategory || categories[0] || 'Other';
  const specific = byCategory[category] || byCategory.Other;

  return [...common, ...specific];
}

export const COMMON_FORM_FIELD_IDS = ['applicationPurpose', 'operationalNotes', 'declarationAccepted'];

export const APPLICANT_FIELD_IDS = [
  'applicantFullName',
  'applicantEmail',
  'applicantPhone',
  'applicantDesignation',
  'applicantIdType',
  'applicantIdNumber',
  'correspondenceAddress',
];

export const META_FIELD_IDS = ['businessId', 'approvalId', 'complianceRecordId'];

export function createInitialApplicationData() {
  return {
    businessId: '',
    approvalId: '',
    applicationPurpose: '',
    operationalNotes: '',
    foodActivityType: '',
    premisesType: '',
    productionCategory: '',
    workerCountRange: '',
    outletType: '',
    serviceMode: '',
    businessStage: '',
    activityCategory: '',
    applicantFullName: '',
    applicantEmail: '',
    applicantPhone: '',
    applicantDesignation: '',
    applicantIdType: '',
    applicantIdNumber: '',
    correspondenceAddress: '',
    declarationAccepted: false,
  };
}

export function generateApplicationNumber() {
  const year = new Date().getFullYear();
  const stamp = Date.now().toString().slice(-6);
  const rand = Math.floor(100 + Math.random() * 900);
  return `BF-${year}-${stamp}${rand}`;
}

export function formatAppDate(value) {
  if (!value) return '-';
  return new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(value));
}

function createSeedTimeline(submittedAt, currentStatus, currentLabel) {
  return [
    { label: 'Application prepared', at: submittedAt, complete: true },
    { label: 'Demo submission recorded', at: submittedAt, complete: true },
    {
      label: currentLabel,
      at: currentStatus === APPLICATION_STATUSES.SUBMITTED ? null : submittedAt,
      complete: currentStatus !== APPLICATION_STATUSES.SUBMITTED,
    },
  ];
}

export const DEMO_APPLICATION_RECORDS = [
  {
    id: 'BF-24018',
    status: APPLICATION_STATUSES.UNDER_REVIEW,
    businessId: 'BIZ-MH-1001',
    businessName: 'Greenfield Foods Ltd.',
    businessCategory: 'Restaurant/Food',
    approvalId: 'mh-food-business-enquiry',
    approvalName: 'Food Establishment Permit',
    department: 'Food & Drug Administration (Demo)',
    submittedAt: '2026-12-18T10:30:00.000Z',
    updatedAt: '2026-12-19T10:30:00.000Z',
    applicantFullName: 'Ava Morgan',
    statusHistory: [
      { status: APPLICATION_STATUSES.SUBMITTED, at: '2026-12-18T10:30:00.000Z', note: 'Demo submission recorded in this workspace.' },
      { status: APPLICATION_STATUSES.UNDER_REVIEW, at: '2026-12-19T10:30:00.000Z', note: 'Sample status for UI demonstration only.' },
    ],
    timeline: createSeedTimeline('2026-12-18T10:30:00.000Z', APPLICATION_STATUSES.UNDER_REVIEW, 'Under review (demo)'),
    officerRemarks: [{ at: '2026-12-19T10:30:00.000Z', text: 'Sample officer remark: review is in progress. This is not a real government decision.' }],
    isDemo: true,
  },
  {
    id: 'DRAFT-2026-11021',
    status: APPLICATION_DRAFT_STATUSES.DRAFT,
    businessId: 'BIZ-MH-1002',
    businessName: 'Northstar Logistics',
    approvalId: 'mh-shop-establishment-enquiry',
    approvalName: 'Shop & Establishment Registration Enquiry',
    department: 'Labour Department (Demo)',
    submittedAt: null,
    updatedAt: '2026-12-19T09:15:00.000Z',
    applicantFullName: 'Ava Morgan',
    applicantEmail: 'ava.morgan@example.com',
    formValues: {
      ...createInitialApplicationData(),
      businessId: 'BIZ-MH-1002',
      approvalId: 'mh-shop-establishment-enquiry',
      applicationPurpose: 'New approval / registration',
      applicantFullName: 'Ava Morgan',
      applicantEmail: 'ava.morgan@example.com',
      operationalNotes: 'Sample saved draft for the application workflow demonstration.',
    },
    statusHistory: [
      { status: APPLICATION_STATUSES.DRAFT, at: '2026-12-19T09:15:00.000Z', note: 'Sample saved draft.' },
    ],
    timeline: [],
    officerRemarks: [],
    isDemo: true,
  },
  {
    id: 'BF-24012',
    status: APPLICATION_STATUSES.ACTION_REQUIRED,
    businessId: 'BIZ-MH-1002',
    businessName: 'Northstar Logistics',
    businessCategory: 'Other',
    approvalId: 'mh-shop-establishment-enquiry',
    approvalName: 'Business Registration',
    department: 'Labour Department (Demo)',
    submittedAt: '2026-12-16T10:30:00.000Z',
    updatedAt: '2026-12-19T12:15:00.000Z',
    applicantFullName: 'Ava Morgan',
    documents: {
      'supporting-note': [{ id: 'demo-file-address', name: 'proof-of-address-demo.pdf', size: 184320, type: 'application/pdf' }],
    },
    statusHistory: [
      { status: APPLICATION_STATUSES.SUBMITTED, at: '2026-12-16T10:30:00.000Z', note: 'Demo submission recorded in this workspace.' },
      { status: APPLICATION_STATUSES.ACTION_REQUIRED, at: '2026-12-19T12:15:00.000Z', note: 'Sample document follow-up for UI demonstration only.' },
    ],
    timeline: createSeedTimeline('2026-12-16T10:30:00.000Z', APPLICATION_STATUSES.ACTION_REQUIRED, 'Action required (demo)'),
    officerRemarks: [{ at: '2026-12-19T12:15:00.000Z', text: 'Sample officer remark: a clearer proof of address was requested. This is not a real government decision.' }],
    isDemo: true,
  },
  {
    id: 'BF-23998',
    status: APPLICATION_STATUSES.APPROVED,
    businessId: 'BIZ-MH-1003',
    businessName: 'Cedar & Stone Retail',
    businessCategory: 'Retail/Shops',
    approvalId: 'mh-shop-establishment-enquiry',
    approvalName: 'Operating Licence',
    department: 'Local Business Office (Demo)',
    submittedAt: '2026-12-12T10:30:00.000Z',
    updatedAt: '2026-12-18T15:00:00.000Z',
    applicantFullName: 'Ava Morgan',
    statusHistory: [
      { status: APPLICATION_STATUSES.SUBMITTED, at: '2026-12-12T10:30:00.000Z', note: 'Demo submission recorded in this workspace.' },
      { status: APPLICATION_STATUSES.UNDER_REVIEW, at: '2026-12-14T10:30:00.000Z', note: 'Sample status for UI demonstration only.' },
      { status: APPLICATION_STATUSES.APPROVED, at: '2026-12-18T15:00:00.000Z', note: 'Sample approval status for UI demonstration only.' },
    ],
    timeline: createSeedTimeline('2026-12-12T10:30:00.000Z', APPLICATION_STATUSES.APPROVED, 'Approved (demo)'),
    officerRemarks: [{ at: '2026-12-18T15:00:00.000Z', text: 'Sample officer remark: this record is marked approved for demonstration. It is not a real government decision.' }],
    isDemo: true,
  },
  {
    id: 'BF-23974',
    status: APPLICATION_STATUSES.SUBMITTED,
    businessId: 'BIZ-MH-1004',
    businessName: 'Meridian Health Group',
    businessCategory: 'Other',
    approvalId: '',
    approvalName: 'Health Facility Permit',
    department: 'Health Department (Demo)',
    submittedAt: '2026-12-08T10:30:00.000Z',
    updatedAt: '2026-12-08T10:30:00.000Z',
    applicantFullName: 'Ava Morgan',
    statusHistory: [
      { status: APPLICATION_STATUSES.SUBMITTED, at: '2026-12-08T10:30:00.000Z', note: 'Demo submission recorded in this workspace.' },
    ],
    timeline: createSeedTimeline('2026-12-08T10:30:00.000Z', APPLICATION_STATUSES.SUBMITTED, 'Awaiting demo review'),
    officerRemarks: [],
    isDemo: true,
  },
];
