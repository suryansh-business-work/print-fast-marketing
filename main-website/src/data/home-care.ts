export const intents = {
  explore: "Just exploring",
  compare: "Planning a campaign",
  ready: "Ready to mail",
};
export const types = {
  privateduty: "Private duty",
  homehealth: "Home health",
  hospice: "Hospice",
  startup: "Starting an agency",
};
export const states = {
  NJ: "New Jersey",
  NY: "New York",
  CT: "Connecticut",
  MA: "Massachusetts",
  NH: "New Hampshire",
  ME: "Maine",
  NC: "North Carolina",
  FL: "Florida",
  MS: "Mississippi",
  TX: "Texas",
  AZ: "Arizona",
  CA: "California",
  CO: "Colorado",
  UT: "Utah",
  IL: "Illinois",
  DE: "Delaware",
  RI: "Rhode Island",
  SC: "South Carolina",
  VA: "Virginia",
  WV: "West Virginia",
  OH: "Ohio",
};
export const listCriteria = [
  "Owner-occupied homes",
  "Householder age 65+, or adult children 45 to 75",
  "Home value and length of residence, for private-pay agencies",
  "Inside the ZIP codes, towns or 55+ communities you serve",
];
export const audiences = [
  {
    id: "adultkids",
    name: "Adult children, 45 to 75",
    hook: "Reach the one who makes the call.",
    line: "The son or daughter nearby chooses the agency. Your card is on their kitchen counter first.",
  },
  {
    id: "seniors",
    name: "Homeowners 65+",
    hook: "Private-pay clients who own their home.",
    line: "Homeownership is a strong ability-to-pay signal. Big type, plain words, one phone number.",
  },
  {
    id: "communities",
    name: "55+ and active adult communities",
    hook: "A whole community on one route.",
    line: "Mail every door in the carrier routes that cover these communities.",
  },
  {
    id: "referral",
    name: "Referral sources",
    hook: "Be the name on the discharge planner’s desk.",
    line: "Discharge planners, physician offices, elder law attorneys and senior centers refer families every week.",
  },
  {
    id: "recruit",
    name: "Caregiver recruiting",
    hook: "Can’t staff the hours? Mail for caregivers too.",
    line: "Recruit aides who live close to the clients they’ll serve, including near CNA and nursing programs.",
  },
];
export const steps = [
  [
    "Card lands",
    "Three drops to the same households. Custom QR code to your page.",
  ],
  [
    "Family looks you up",
    "They search Google or ask ChatGPT. Your site and reviews answer.",
  ],
  [
    "Ads remind them",
    "Optional Meta or ChatGPT ads reach the same neighborhoods that week.",
  ],
  [
    "Client starts care",
    "You log the inquiry in your own CRM and tell us what worked.",
  ],
  ["Thank-you card", "A thank-you and review-request card goes to the family."],
  [
    "Reviews feed the next drop",
    "Fresh reviews and referrals help the next family find you.",
  ],
];
export const faqs = [
  [
    "Does direct mail still work for home care agencies?",
    "A postcard can reach both the person receiving care and the family member arranging it. Plan repeated drops and track inquiries in your CRM to learn what works in your service area.",
  ],
  [
    "Who should a home care postcard be sent to?",
    "Start with adult children arranging care, homeowners aged 65 and older, or local 55+ communities. Referral partners and caregiver recruits need their own message.",
  ],
  [
    "Can you target 55+ communities with direct mail?",
    "Yes. PrintFast can map active adult communities and mail the carrier routes that cover them. Route boundaries may extend beyond a community.",
  ],
  [
    "Can a Medicare home health or hospice agency offer a gift in a mailer?",
    "Have your compliance officer or healthcare attorney review the specific offer before printing. An education-first mailer can introduce your services without a gift or discount.",
  ],
  [
    "Do you provide call tracking or reporting?",
    "Each card gets a custom QR code to your chosen page. Your team logs inquiries in its own CRM. PrintFast does not provide call tracking or attribution dashboards.",
  ],
  [
    "How do ChatGPT and Meta ads work with my postcards?",
    "Optional ad campaigns can run in the same neighborhoods around your mail drop. Choose Meta, ChatGPT or both. Ad management and ad spend are separate from mailing costs.",
  ],
  [
    "Where does PrintFast mail?",
    "PrintFast serves agencies in the continental United States from Lakewood, New Jersey. Your plan can focus on ZIP codes, towns or communities within your service area.",
  ],
].map(([question, answer]) => ({ question, answer }));
