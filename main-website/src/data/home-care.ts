// Copy for /lp/home-care/, from "PrintFast In-Home Care Landing Page (updated)".

export const agencyServices = [
  'Companion care / homemaker services',
  'Personal care / private-duty home care',
  'Skilled home health / visiting nursing',
  'In-home physical, occupational or speech therapy',
  'Hospice / palliative support',
  'Other in-home support',
];

export const goals = [
  {
    title: 'Attract new clients',
    text: 'Reach people seeking help at home and the relatives or friends arranging their care.',
  },
  {
    title: 'Build referral relationships',
    text: 'Support outreach to care managers, discharge teams and other referral professionals.',
  },
  { title: 'Recruit care professionals', text: 'Promote open positions in the areas where you need staff.' },
  { title: 'Expand your local reach', text: 'Introduce your services in new neighborhoods and communities.' },
];

export const segments = [
  {
    title: 'Owner-occupied homes in 55+ communities',
    text: 'Identify specific active adult and age-restricted communities, then refine by available ownership and address data.',
  },
  {
    title: 'Older homeowners and long-time residents',
    text: 'Explore age ranges such as 65+, homeownership, length of residence and local geography.',
  },
  {
    title: 'Family decision-makers',
    text: 'Reach selected adult age groups, including people who may help relatives or friends arrange care.',
    note: 'Demographics do not establish caregiving status.',
  },
  {
    title: 'Private-pay market segments',
    text: 'Where appropriate, combine household income estimates, home value and ownership with geography.',
    note: 'These are indicators, not proof of ability to pay.',
  },
  {
    title: 'Referral and recruitment audiences',
    text: 'Separate business-list outreach to referral professionals from employment campaigns for eligible local audiences.',
  },
];

export const audienceOptions = [
  'Owner-occupied 55+ communities',
  'Adults 65+ / older homeowners',
  'Long-time homeowners',
  'Adult family decision-maker age groups',
  'Income / home value segments',
  'Specific neighborhoods or carrier routes',
  'Professional referral contacts',
  'Prospective care professionals',
  'Existing agency contacts (where permitted)',
  'Other / help me identify my audience',
];

export const challenges = [
  'Not reaching the right households',
  'Too few inquiries',
  'Difficulty measuring response',
  'Cost or budget concerns',
  'Inconsistent messaging or mailing frequency',
  'Limited time to manage marketing',
  'Caregiver capacity or service-area limitations',
  'Other / just getting started',
];

export const stats = [
  { figure: '75%', text: 'of adults 50+ want to remain in their current homes as they age.', ref: 1 },
  {
    figure: '54%',
    text: 'of advertising mail was read in households headed by someone over 65, in the USPS FY2025 survey.',
    ref: 2,
  },
  {
    figure: '40%+',
    text: 'of respondents booked an in-home appointment in one reported 2026 home care mail campaign.',
    ref: 3,
  },
];

export const steps = [
  ['01 / Plan', 'Review your audience, previous experience, territory and budget.'],
  ['02 / Create', 'Develop coordinated postcard and social creative for your approval.'],
  ['03 / Launch', 'Arrange mailing and selected digital services.'],
  ['04 / Review', 'Evaluate available response data and refine future campaigns.'],
];

export const nextSteps = [
  "We review your agency's services, territory and goals.",
  'We discuss available audience segments, creative options and mailing quantities.',
  'We recommend an appropriate campaign and provide a customized quote.',
];

const IK = 'https://ik.imagekit.io/PFdigitalmarketing/Landing%20pages/Home%20Care/';

/** Sample postcards for the carousel: [file name, updatedAt, alt text]. */
export const samplePostcards = (
  [
    ['South Carolina Home Care Postcard', '1796728271345', 'South Carolina home care postcard'],
    ['TX Lone Star Home Care Flyer-1', '1796728271454', 'Texas Lone Star home care flyer'],
    ['TX Lone Star Home Care Flyer', '1796728271476', 'Texas Lone Star home care flyer, alternate design'],
    ['Virginia Home Care Postcard on Table', '1796728271683', 'Virginia home care postcard on a table'],
    ['West V Mountain State Home Care Postcard', '1796728272571', 'West Virginia Mountain State home care postcard'],
    ['VT Green Mountain Home Care Postcard', '1796728272313', 'Vermont Green Mountain home care postcard'],
    ['SC Palmetto Home Care in South Carolina', '1796728275570', 'South Carolina Palmetto home care postcard'],
    ['Ohio In-Home Care Postcard', '1796728277756', 'Ohio in-home care postcard'],
    ['FL Sunshine Home Care Florida Postcard', '1796728277980', 'Florida Sunshine home care postcard'],
    ['Delaware Coastal Home Care Postcard', '1796728277572', 'Delaware Coastal home care postcard'],
    ['Connecticut Home Care by the Sea', '1796728277266', 'Connecticut home care by the sea postcard'],
    ['Colorado Care at Home Postcard', '1796728277277', 'Colorado care at home postcard'],
    ['CA', '1796728277627', 'California home care postcard'],
    ['Maryland Chesapeake Home Care Postcard', '1796728277518', 'Maryland Chesapeake home care postcard'],
    ['AZ Sonoran Home Care in Arizona', '1796728277321', 'Arizona Sonoran home care postcard'],
    ['PA Keystone Home Care Postcard', '1796728277590', 'Pennsylvania Keystone home care postcard'],
    ['NJ Garden State Home Care Postcard', '1796728277515', 'New Jersey Garden State home care postcard'],
    ['NY Hudson Home Care Postcard Display', '1796728277718', 'New York Hudson home care postcard display'],
    ['GA Peach State Care Mail Postcard', '1796728278714', 'Georgia Peach State home care postcard'],
    ['Hawaii Aloha Care Mail Postcard Scene', '1796728277544', 'Hawaii Aloha home care postcard scene'],
    ['Montana Big Sky Home Care Flyer', '1796728279227', 'Montana Big Sky home care flyer'],
    ['MASS Bay State Home Care Postcard', '1796728277405', 'Massachusetts Bay State home care postcard'],
    ['Illinois Prairie State Home Care Postcard', '1796728277417', 'Illinois Prairie State home care postcard'],
    ['Maine Coast Home Care Postcard', '1796728277614', 'Maine Coast home care postcard'],
  ] as const
).map(([file, updatedAt, alt]) => {
  const base = `${IK}${encodeURIComponent(file)}.png?updatedAt=${updatedAt}`;
  return { alt, src: `${base}&tr=w-640`, srcset: `${base}&tr=w-480 480w, ${base}&tr=w-640 640w, ${base}&tr=w-960 960w` };
});

/** Responsive ImageKit source for a 1536x1024 creative in the Home Care folder. */
const creative = (file: string, alt: string, updatedAt?: string) => {
  const base = `${IK}${encodeURIComponent(file)}.png${updatedAt ? `?updatedAt=${updatedAt}&` : '?'}`;
  return {
    alt,
    src: `${base}tr=w-960`,
    srcset: `${base}tr=w-480 480w, ${base}tr=w-640 640w, ${base}tr=w-960 960w, ${base}tr=w-1280 1280w`,
    width: 1536,
    height: 1024,
  };
};

/** Hero banner shown above the services checklist. */
export const heroImage = creative(
  'Banner_Homecare marketing 01',
  'Home care marketing postcard: age in place, recover at home, live with support',
);

/** Creative for the "From the mailbox…" campaign cards. */
export const campaignImages = {
  directMail: creative(
    'Targeted_direct_mail_Homecare marketing 02',
    'Sample targeted direct mail postcard for a home care agency',
    '1796989717109',
  ),
  social: creative(
    'Coordinated_social_media_Homecare marketing 03',
    'Sample coordinated social media post for a home care agency',
  ),
};

export const faqs = [
  [
    'Does direct mail work for home care agencies?',
    'It can generate inquiries and appointments. A 2026 Fountain Hill Home Care campaign reported that more than 40% of respondents scheduled an in-home appointment [3]. This is a respondent-to-appointment rate, not a percentage of all mail recipients.',
  ],
  [
    'What response rate should I expect from home care postcards?',
    'There is no verified universal home care response rate. USPS FY2025 data found 36% of prospect Marketing Mail was read and 3% was rated very likely to receive a response [2]. Stated intent is not measured response. We recommend tracking your actual results instead of relying on a fixed percentage.',
  ],
  [
    'Can I target owner-occupied homes in 55+ communities?',
    'Yes, where community address records and ownership indicators are available. We can review specific retirement communities, age ranges, homeowner status and geography to build an appropriate list.',
  ],
  [
    'Can I target people recovering from surgery or needing a nurse?',
    'We can market in-home recovery and nursing services using appropriate geographic and demographic segments or professional referral lists. We do not identify households by medical diagnoses, surgery history or private health information.',
  ],
  [
    'How does social media support my postcard campaign?',
    'Matching branding and service messaging can help people recognize your agency online after receiving a postcard. Paid advertising can extend reach to eligible audiences, but identical household-level delivery is not guaranteed.',
  ],
  [
    'What does a direct mail campaign cost?',
    'Pricing depends on list size, postcard format, design, postage, frequency and any selected digital services. We provide a custom quote based on your actual requirements.',
  ],
  [
    'How should we measure results?',
    'Use unique QR codes and landing pages, available phone tracking, and agency-reported inquiries, assessments and new clients. Compare campaign cost against actual qualified leads and client acquisitions.',
  ],
  [
    'Can clinical home health, therapy and hospice agencies use these campaigns?',
    'Yes. Campaigns should reflect your actual services, qualifications, eligibility criteria and service area. Your compliance team should approve healthcare claims and offers before distribution. Recruitment ads must follow applicable employment advertising rules.',
  ],
].map(([question, answer]) => ({ question, answer }));

export const sources = [
  { text: 'AARP, 2024 Home & Community Preferences Survey.' },
  { text: 'USPS FY2025 Household Mail Survey, Figure 5.8 and Table 5.5.' },
  { text: 'Reuben Rink, Fountain Hill Home Care, spring 2026 campaign.', note: 'Vendor-reported.' },
  {
    text: 'PostcardMania, TruCare Home Care Services case study.',
    note: 'Vendor-reported; campaign date not specified.',
  },
];
