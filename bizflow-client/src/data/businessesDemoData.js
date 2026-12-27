export const BUSINESS_CATEGORIES = [
  'Manufacturing',
  'Restaurant/Food',
  'Retail/Shops',
  'IT/IT Services',
  'Startup/Small Business',
  'Other',
];

export const BUSINESS_TYPES = [
  'Sole Proprietorship',
  'Partnership',
  'Limited Liability Partnership (LLP)',
  'Private Limited Company',
  'Public Limited Company',
  'Co-operative',
  'Other',
];

export const BUSINESS_STATES = [
  'Maharashtra',
  'Gujarat',
  'Goa',
  'Karnataka',
  'Madhya Pradesh',
  'Rajasthan',
  'Tamil Nadu',
  'Telangana',
];

export const EMPTY_BUSINESS_FORM = {
  businessName: '',
  category: '',
  businessType: '',
  description: '',
  state: 'Maharashtra',
  district: '',
  city: '',
  pincode: '',
  fullAddress: '',
  registrationNumber: '',
};

export const DEMO_BUSINESSES = [
  {
    id: 'BIZ-MH-1001',
    businessName: 'Greenfield Foods Ltd.',
    category: 'Restaurant/Food',
    businessType: 'Private Limited Company',
    description: 'Regional food processing and distribution, serving retailers across western Maharashtra.',
    state: 'Maharashtra',
    district: 'Pune',
    city: 'Pune',
    pincode: '411004',
    fullAddress: '204 Riverside Plaza, Deccan Gymkhana, Pune, Maharashtra 411004',
    registrationNumber: 'DEMO-MH-2022-0184',
  },
  {
    id: 'BIZ-MH-1002',
    businessName: 'Northstar Logistics',
    category: 'Other',
    businessType: 'Limited Liability Partnership (LLP)',
    description: 'Commercial transport and logistics services for growing local businesses.',
    state: 'Maharashtra',
    district: 'Mumbai Suburban',
    city: 'Mumbai',
    pincode: '400051',
    fullAddress: '6th Floor, Crescent Business Park, Bandra East, Mumbai, Maharashtra 400051',
    registrationNumber: 'DEMO-MH-2021-0627',
  },
  {
    id: 'BIZ-MH-1003',
    businessName: 'Cedar & Stone Retail',
    category: 'Retail/Shops',
    businessType: 'Partnership',
    description: 'Independent home and lifestyle retail stores with an online catalogue.',
    state: 'Maharashtra',
    district: 'Nagpur',
    city: 'Nagpur',
    pincode: '440010',
    fullAddress: '18 Central Avenue, Dharampeth, Nagpur, Maharashtra 440010',
    registrationNumber: 'DEMO-MH-2023-0319',
  },
];
