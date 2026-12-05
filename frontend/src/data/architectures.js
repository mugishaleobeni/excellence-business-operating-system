import { OPTIMIZED_IMAGES } from '../assets/optimized/imageManifest'

const makeAndSellImg = OPTIMIZED_IMAGES.archMakeAndSell
const buyAndSellImg = OPTIMIZED_IMAGES.archBuyAndSell
const servicesImg = OPTIMIZED_IMAGES.archServices
const agricultureImg = OPTIMIZED_IMAGES.archAgriculture
const foodHospitalityImg = OPTIMIZED_IMAGES.archFoodHospitality

export const SIX_ARCHITECTURES = [
  {
    id: 'make-and-sell',
    number: '01',
    name: 'Make & Sell',
    shortName: 'Make & Sell',
    slug: 'make-and-sell',
    headline: 'You Make It. We Help You Manage It.',
    description:
      'From raw materials to finished products, ExBOS helps manufacturers manage production, calculate costs, track inventory, and monitor sales.',
    capabilities: ['Production', 'Raw Materials', 'Finished Goods', 'Sales', 'Profitability'],
    image: makeAndSellImg.src,
    thumb: makeAndSellImg.small,
    imageSet: makeAndSellImg,
    videoUrl: '',
    examples: ['Bakeries & Confectioneries', 'Tailoring & Garment Workshops', 'Furniture & Carpentry Studios', 'Soap & Cosmetics Producers', 'Food Processing Units'],
    workflows: [
      'Raw Material Procurement & Stock Alerts',
      'Recipe / Formula Unit Cost Auto-Calculation',
      'Batch Production Log (Inputs vs Outputs)',
      'Waste, Spoilage & Margin Underpricing Detection',
      'Custom & Bulk Orders with Deposit Tracking'
    ],
    dashboardFeatures: [
      'True Unit Production Cost vs Selling Price Alert',
      'Raw Material Consumption & Reorder Warnings',
      'Batch Yield Efficiency & Spoilage Monitor',
      'Customer Custom Order Deposit & Balance Tracker'
    ],
    howExbosHelps:
      'Most makers price by guessing and discover too late that raw material price increases wiped out their profit. ExBOS links your recipes and material costs directly to every batch so you know your exact unit margin before selling.',
    navigation: {
      Overview: ['Dashboard', 'Where Is My Money', 'Production Alerts'],
      Stock: ['Finished Goods', 'Raw Materials', 'Batch Runs', 'Recipes & Formulas', 'Low Stock', 'Categories'],
      Sales: ['All Sales', 'Sales Trends'],
      Purchases: ['All Purchases', 'Unpaid Purchases', 'Purchase Returns'],
      Customers: ['Customer Directory', 'Outstanding Balances'],
      Suppliers: ['All Suppliers', 'Amounts Owed'],
      Expenses: ['All Expenses', 'Expense Categories'],
      Reports: ['Production & Yield', 'Sales & Margins', 'Profit & Loss', 'Cash Movement', 'RRA Tax Center'],
      Documents: ['Document Explorer', 'Recent Documents', 'Share & Export'],
      Integrations: ['Gmail', 'Google Drive', 'WhatsApp'],
      Settings: ['Business Profile', 'Branch Management', 'Team & Permissions', 'RRA Tax & EBM', 'Subscription']
    }
  },
  {
    id: 'buy-and-sell',
    number: '02',
    name: 'Buy & Sell',
    shortName: 'Buy & Sell',
    slug: 'buy-and-sell',
    headline: 'Buy Smarter. Sell Better.',
    description:
      'Keep your purchases, suppliers, products, inventory, sales, and customer balances organized in one place.',
    capabilities: ['Purchases', 'Inventory', 'Sales', 'Suppliers', 'Profits'],
    image: buyAndSellImg.src,
    thumb: buyAndSellImg.small,
    imageSet: buyAndSellImg,
    videoUrl: '',
    examples: ['Retail Shops & Mini-Markets', 'Pharmacies & Cosmetics Stores', 'Hardware & Building Materials', 'Electronics & Phone Boutiques', 'Wholesale Distributors'],
    workflows: [
      'True Landed Cost Calculation (Purchase + Transport + Moto + Loading)',
      'Fast Moving vs Dead Stock ("Money Sleeping on the Shelf") Analysis',
      'Customer Credit Book & Automated Payment Reminders',
      'Supplier Payables & Purchase Reorder Suggestions',
      'Batch Expiry Date & Damaged Goods Tracking'
    ],
    dashboardFeatures: [
      'Product Margin & True Landed Cost Matrix',
      'Dead Stock & Low-Stock Warning System',
      'Customer Credit Book with Overdue Days',
      'Expiry Tracker for Pharmacies & Supermarkets'
    ],
    howExbosHelps:
      'Retailers often confuse daily sales cash with real profit while ignoring transport costs and slow-moving stock. ExBOS calculates landed cost per item, reveals money sleeping on shelves, and tracks every customer debt.',
    navigation: {
      Overview: ['Dashboard', 'Where Is My Money', 'Alerts & Dead Stock'],
      Products: ['All Products', 'Stock', 'Low Stock', 'Categories'],
      Sales: ['All Sales', 'Sales Trends'],
      Purchases: ['All Purchases', 'Unpaid Purchases', 'Purchase Returns'],
      Customers: ['Customer Directory', 'Outstanding Balances'],
      Suppliers: ['All Suppliers', 'Amounts Owed'],
      Expenses: ['All Expenses', 'Expense Categories'],
      Reports: ['Sales Report', 'Stock Report', 'Purchases Report', 'Profit & Loss', 'Cash Movement', 'Customer Debts', 'Supplier Debts', 'RRA Tax Center'],
      Settings: ['Business Profile', 'Branch Management', 'Team & Permissions', 'RRA Tax & EBM', 'Subscription'],
      Documents: ['Overview', 'Invoices', 'Receipts', 'Quotations', 'Purchase Orders', 'Statements', 'Sent History', 'Templates'],
      Integrations: ['Gmail', 'Google Drive', 'WhatsApp']
    }
  },
  {
    id: 'services',
    number: '03',
    name: 'Service-Based Business',
    shortName: 'Service-Based',
    slug: 'services',
    headline: 'Your Skills. Your Business. Your Growth.',
    description:
      'Manage services, bookings, customers, invoices, and payments while staying focused on delivering excellent service.',
    capabilities: ['Services', 'Appointments', 'Jobs', 'Customers', 'Payments'],
    image: servicesImg.src,
    thumb: servicesImg.small,
    imageSet: servicesImg,
    videoUrl: '',
    examples: ['Salons, Spas & Barbershops', 'Auto & Electronics Repair Workshops', 'Consultancies & Creative Agencies', 'Cleaning & Maintenance Services', 'Construction & Installation Projects'],
    workflows: [
      'Service Catalogue with Duration, Pricing & Consumable Supplies',
      'Appointment & Booking Calendar with Client Reminders',
      'Client Deposits, Milestones & Remaining Balances',
      'Staff Schedule, Commissions & Revenue per Staff Member',
      'Project Estimates, Change Orders & Cash Gap Tracking'
    ],
    dashboardFeatures: [
      'Booking Calendar & No-Show Rate Monitor',
      'Revenue & Commission Breakdown per Staff Member',
      'Consumable Supplies Used per Service (Shampoo, Spare Parts)',
      'Project Milestone Cash Gap (Spent vs Received)'
    ],
    howExbosHelps:
      'Service businesses lose revenue through client no-shows, unrecorded consumables, and unpaid balances. ExBOS tracks deposits, staff productivity, supplies used per job, and client history in one clear workspace.',
    navigation: {
      Overview: ['Dashboard', 'Where Is My Money', 'Upcoming Bookings'],
      Services: ['Service Catalogue', 'Consumables & Supplies', 'Service Categories'],
      'Jobs & Bookings': ['All Jobs', 'Bookings & Calendar', 'In Progress', 'Completed & Invoiced'],
      Customers: ['Customer Directory', 'Outstanding Balances'],
      Suppliers: ['All Suppliers', 'Amounts Owed'],
      Expenses: ['All Expenses', 'Expense Categories'],
      Reports: ['Sales Report', 'Stock Report', 'Purchases Report', 'Profit & Loss', 'Cash Movement', 'Customer Debts', 'Supplier Debts', 'RRA Tax Center'],
      Settings: ['Business Profile', 'Branch Management', 'Staff & Commissions', 'RRA Tax & EBM', 'Subscription'],
      Documents: ['Overview', 'Invoices', 'Receipts', 'Quotations', 'Purchase Orders', 'Statements', 'Sent History', 'Templates'],
      Integrations: ['Gmail', 'Google Drive', 'WhatsApp']
    }
  },
  {
    id: 'agriculture',
    number: '04',
    name: 'Livestock & Animal Farming',
    shortName: 'Livestock',
    slug: 'agriculture',
    headline: 'From Breeding to Market, Stay in Total Control.',
    description:
      'Organize livestock herds and flocks, feed depletion, breeding cycles, veterinary care, and real profit per head with Six-Month Survival Intelligence.',
    capabilities: ['Livestock', 'Animal Health', 'Feed Management', 'Breeding', 'Production Costs', 'Sales'],
    image: agricultureImg.src,
    thumb: agricultureImg.small,
    imageSet: agricultureImg,
    videoUrl: '',
    examples: ['Pig Farming & Livestock Breeding', 'Poultry (Layers & Broilers)', 'Dairy Farming & Milk Production', 'Goats & Sheep Husbandry', 'Integrated Multi-Livestock Farms (AGUKA Model)'],
    workflows: [
      'Six-Month Business Survival Calculator (Green / Yellow / Red Status)',
      'Smart Budget Classification (Fixed Capital vs Livestock vs Safety Budget)',
      'Intelligent Feed Management & Run-Out Date Prediction',
      'Livestock Investment & Breeding Readiness Verification',
      'Livestock Trading Intelligence & Expansion Sustainability Evaluator'
    ],
    dashboardFeatures: [
      'Six-Month Financial Survival Indicator & Cash Flow Simulator',
      'Feed Duration Forecast (kg remaining & cost per kg)',
      'Smart Breeding Readiness Check (Age, Weight & Health)',
      'Expansion Intelligence & AGUKA Circular Growth Model'
    ],
    howExbosHelps:
      'Farms fail when owners expand livestock before securing 6 months of feed and operating reserves. ExBOS forecasts feed run-out dates, separates breeding from trading profit, and tells you if your farm can survive 6 months without sales.',
    navigation: {
      Overview: ['Dashboard', 'Where Is My Money', 'Survival Runway & AI Advice'],
      Livestock: ['Animal Register', 'Feed Management', 'Breeding & Births', 'Health & Vet Care', 'Daily Production', 'Livestock Sales & Profit'],
      Sales: ['Farm Sales', 'Sales Trends'],
      Purchases: ['Feed & Input Orders', 'Unpaid Purchases'],
      Expenses: ['All Expenses', 'Budget Categories (Auto-Sorted)'],
      Reports: ['Sales Report', 'Stock Report', 'Purchases Report', 'Profit & Loss', 'Cash Movement', 'Customer Debts', 'Supplier Debts', 'RRA Tax Center'],
      Settings: ['Farm Profile', 'Branch Management', 'Survival Period Settings', 'RRA Tax & EBM', 'Subscription'],
      Documents: ['Overview', 'Invoices', 'Receipts', 'Quotations', 'Purchase Orders', 'Statements', 'Sent History', 'Templates'],
      Integrations: ['Gmail', 'Google Drive', 'WhatsApp']
    }
  },
  {
    id: 'food-and-hospitality',
    number: '05',
    name: 'Food & Hospitality',
    shortName: 'Food & Hospitality',
    slug: 'food-and-hospitality',
    headline: 'Serve Better. Waste Less. Earn More.',
    description:
      'Manage restaurant menus, recipes, ingredients, orders, expenses, and hospitality operations with greater clarity.',
    capabilities: ['Menus', 'Recipes', 'Orders', 'Ingredient Stock', 'Accommodation'],
    image: foodHospitalityImg.src,
    thumb: foodHospitalityImg.small,
    imageSet: foodHospitalityImg,
    videoUrl: '',
    examples: ['Restaurants, Cafes & Bistros', 'Boutique Hotels & Guest Houses', 'Catering & Event Kitchens', 'Fast Food & Cloud Kitchens', 'Lodges & Resort Operations'],
    workflows: [
      'Menu & Recipe Costing with Automatic Ingredient Deduction',
      'Live Kitchen Order Queue & Table Billing',
      'Kitchen Spoilage, Portion Control & Waste Tracking',
      'Accommodation Rooms, Reservations & Check-In / Check-Out',
      'Housekeeping Status & Consolidated Guest Folio Billing'
    ],
    dashboardFeatures: [
      'Dual Mode: Restaurant Operations + Accommodation Management',
      'Recipe Food Cost % & Portion Margin Monitor',
      'Live Kitchen Orders & Ingredient Low-Stock Alerts',
      'Room Occupancy, Check-In/Out & Guest Billing'
    ],
    howExbosHelps:
      'Kitchen waste and unmeasured portion sizes quietly drain restaurant profits. ExBOS connects every menu order to ingredient stock and combines restaurant and guest room billing in one unified workspace.',
    navigation: {
      Overview: ['Dashboard', 'Where Is My Money', 'Live Kitchen & Rooms'],
      'Restaurant & Bar': ['Menu Items', 'Orders & Kitchen Queue', 'Tables & Bills'],
      'Rooms & Lodging': ['Rooms Register', 'Reservations & Check-In', 'Guest Folios'],
      'Ingredients & Stock': ['Kitchen Ingredients', 'Low Stock & Waste'],
      Purchases: ['All Purchases', 'Unpaid Purchases'],
      Suppliers: ['All Suppliers', 'Amounts Owed'],
      Expenses: ['All Expenses', 'Expense Categories'],
      Reports: ['Sales Report', 'Stock Report', 'Purchases Report', 'Profit & Loss', 'Cash Movement', 'Customer Debts', 'Supplier Debts', 'RRA Tax Center'],
      Settings: ['Restaurant & Rooms Setup', 'Branch Management', 'Staff & Shifts', 'RRA Tax & EBM', 'Subscription'],
      Documents: ['Overview', 'Invoices', 'Receipts', 'Quotations', 'Purchase Orders', 'Statements', 'Sent History', 'Templates'],
      Integrations: ['Gmail', 'Google Drive', 'WhatsApp']
    }
  },
  {
    id: 'hybrid',
    number: '06',
    name: 'Hybrid Business',
    shortName: 'Hybrid Business',
    slug: 'hybrid',
    headline: 'Multiple Activities. One Powerful System.',
    description:
      'Combine product sales, services, production, and other business activities in one connected workspace.',
    capabilities: ['Multiple Workflows', 'Shared Inventory', 'Finance', 'Consolidated Reports'],
    image:
      'https://images.unsplash.com/photo-1497366216548-37526070297c?auto=format&fit=crop&w=960&q=75&fm=webp',
    thumb:
      'https://images.unsplash.com/photo-1497366216548-37526070297c?auto=format&fit=crop&w=120&q=75&fm=webp',
    videoUrl: '',
    examples: ['Electronics Shop + Repair Workshop', 'Bakery + Retail Mini-Market + Catering', 'Agro-Vet Shop + Farm Operations', 'Salon + Cosmetics Retail Boutique', 'Multi-Branch Trading & Contracting Group'],
    workflows: [
      'Modular Activity Switcher (Combine Retail, Service, Production, Farming)',
      'Selective Stock Tracking Switch (Enable only for chosen items)',
      'Unified Cash, MoMo & Bank Ledger Across All Activities',
      'Activity-by-Activity Profit Comparison vs Consolidated View',
      'Custom Pick-Your-Own Dashboard Widgets'
    ],
    dashboardFeatures: [
      'Activity Profitability Comparison Matrix',
      'Per-Item Stock Tracking Switch (Products vs Services)',
      'Shared Debt, Cash & Mobile Money Control Center',
      'Plug-and-Play Module Activator (Add Recipes, Bookings, or Projects)'
    ],
    howExbosHelps:
      'Many African entrepreneurs run businesses that do not fit into a single box—like selling spare parts while offering repair services. ExBOS lets you combine multiple workflows under one login without double-counting money.',
    navigation: {
      Overview: ['Dashboard', 'Where Is My Money', 'Activity Summary'],
      'Products & Stock': ['All Products', 'Track Stock (On/Off)', 'Low Stock Alerts'],
      'Services & Jobs': ['Service Catalogue', 'Job Schedule'],
      Sales: ['All Sales', 'Sales Trends'],
      Purchases: ['All Purchases', 'Unpaid Purchases'],
      Customers: ['Customer Directory', 'Outstanding Balances'],
      Expenses: ['All Expenses', 'Categories & Activity Tags'],
      Reports: ['Sales Report', 'Stock Report', 'Purchases Report', 'Profit & Loss', 'Cash Movement', 'Customer Debts', 'Supplier Debts', 'RRA Tax Center'],
      Settings: ['Business Activities (On/Off)', 'Branch Management', 'Dashboard Layout', 'RRA Tax & EBM', 'Subscription'],
      Documents: ['Overview', 'Invoices', 'Receipts', 'Quotations', 'Purchase Orders', 'Statements', 'Sent History', 'Templates'],
      Integrations: ['Gmail', 'Google Drive', 'WhatsApp']
    }
  }
]

export const FINANCIAL_TOOLS = [
  {
    id: 'break-even',
    name: 'Break-Even Analysis Calculator',
    shortName: 'Break-Even Calculator',
    tagline: 'Sales needed to cover operating costs',
    description:
      'Calculate exactly how many products or services you must sell each month to cover your fixed and variable operating costs before earning your first franc of profit.',
    formulaNote: 'Break-Even Units = Fixed Monthly Costs ÷ (Selling Price per Unit − Variable Cost per Unit)',
    enabled: true,
    plans: ['Free', 'Bronze', 'Silver', 'Gold']
  },
  {
    id: 'survival-budget',
    name: 'Survival Budget Planner',
    shortName: 'Survival Budget Planner',
    tagline: 'Cash reserves needed during slow sales',
    description:
      'Estimate the exact cash reserve required to keep your business alive for 6 full months even if sales are slow. Fixed Monthly Costs × 6 = Safety Budget.',
    formulaNote: 'Rent + Salaries + Electricity + Internet + Software = Fixed Monthly Cost × 6 = Six-Month Safety Budget',
    enabled: true,
    plans: ['Free', 'Bronze', 'Silver', 'Gold']
  },
  {
    id: 'startup-cost',
    name: 'Startup Cost Calculator',
    shortName: 'Startup Cost Calculator',
    tagline: 'Money required before opening',
    description:
      'Plan every franc needed before opening your doors—equipment, premises, initial inventory, business registration, marketing, and unexpected setup buffers.',
    formulaNote: 'Total Startup Capital = One-Time Setup Assets + Initial Stock + Licensing + Launch Marketing Reserve',
    enabled: true,
    plans: ['Free', 'Bronze', 'Silver', 'Gold']
  },
  {
    id: 'pricing-profit',
    name: 'Pricing & Profit Calculator',
    shortName: 'Pricing & Profit Calculator',
    tagline: 'Whether product/service pricing is sustainable',
    description:
      'Test whether your product or service selling price covers production, transport, and operating overhead while leaving a sustainable net profit margin.',
    formulaNote: 'Net Profit = (Selling Price − Unit Cost) × Expected Volume − Operating Expenses',
    enabled: true,
    plans: ['Free', 'Bronze', 'Silver', 'Gold']
  },
  {
    id: 'emergency-fund',
    name: 'Emergency Fund Planner',
    shortName: 'Emergency Fund Planner',
    tagline: 'Cash buffer for unexpected expenses',
    description:
      'Build a dedicated financial shield for equipment breakdowns, supply chain shocks, or sudden market slowdowns based on your monthly operating reality.',
    formulaNote: 'Additional Savings Needed = (Monthly Operating Expenses × Target Reserve Months) − Existing Emergency Savings',
    enabled: true,
    plans: ['Free', 'Bronze', 'Silver', 'Gold']
  }
]

export const DEFAULT_PRICING_PLANS = [
  {
    id: 'free',
    name: 'Forever Free',
    tier: 'Free',
    priceRWF: 0,
    billingPeriod: 'Forever',
    badge: 'Starter',
    recommended: false,
    accent: 'ice',
    description: 'Essential record keeping and financial survival calculators for new entrepreneurs starting out.',
    limits: { users: 1, products: 35, branches: 1 },
    features: [
      { name: 'Where Is My Money? Core Snapshot', included: true },
      { name: '5 Financial Survival Calculators', included: true },
      { name: 'Daily Sales & Expense Recording', included: true },
      { name: 'Up to 35 Products / Services', included: true },
      { name: 'PDF Report Preview & Print', included: true },
      { name: 'Multi-User Staff Permissions', included: false },
      { name: 'EXCELLENCE BOS WhatsApp Assistant', included: false },
      { name: 'Google Drive & Gmail Automation', included: false }
    ]
  },
  {
    id: 'bronze',
    name: 'Bronze',
    tier: 'Bronze',
    priceRWF: 10000,
    billingPeriod: 'per month',
    badge: 'Growing Small Business',
    recommended: false,
    accent: 'bronze',
    description: 'Complete inventory, customer debt tracking, and landed cost clarity for active shops and makers.',
    limits: { users: 3, products: 300, branches: 1 },
    features: [
      { name: 'Where Is My Money? Core Snapshot', included: true },
      { name: '5 Financial Survival Calculators (Save History)', included: true },
      { name: 'Full Inventory, Landed Cost & Low-Stock Alerts', included: true },
      { name: 'Customer Credit Book & Debt Reminders', included: true },
      { name: 'PDF & CSV Document Exports', included: true },
      { name: 'Up to 3 Staff Accounts', included: true },
      { name: 'EXCELLENCE BOS WhatsApp Assistant', included: false },
      { name: 'Multi-Branch Consolidated Analytics', included: false }
    ]
  },
  {
    id: 'gold',
    name: 'Gold',
    tier: 'Gold',
    priceRWF: 35000,
    billingPeriod: 'per month',
    badge: 'Most Popular · Complete BOS',
    recommended: true,
    accent: 'gold',
    description: 'Unrestricted power across all architectures, AI Survival & Farming Intelligence, WhatsApp Bot, and multi-branch control.',
    limits: { users: 25, products: 'Unlimited', branches: 5 },
    features: [
      { name: 'All 6 Business Architectures & Hybrid Mode', included: true },
      { name: 'Where Is My Money? + Audit Trail & Privacy Lock', included: true },
      { name: 'EXCELLENCE BOS Official WhatsApp Bot Integration', included: true },
      { name: 'Gmail & Google Drive Automated Exports (PDF/XLSX/DOCX)', included: true },
      { name: 'AI Business & 6-Month Survival Forecasting Assistant', included: true },
      { name: 'Up to 5 Branches & 25 Authorized Staff Accounts', included: true },
      { name: 'Priority Onboarding & Dedicated Support', included: true },
      { name: 'Custom Dashboard Layouts & Role Security', included: true }
    ]
  },
  {
    id: 'silver',
    name: 'Silver',
    tier: 'Silver',
    priceRWF: 20000,
    billingPeriod: 'per month',
    badge: 'Professional Operations',
    recommended: false,
    accent: 'silver',
    description: 'Advanced operations, production batch costing, Gmail & Google Drive exports, and team workflows.',
    limits: { users: 8, products: 1500, branches: 2 },
    features: [
      { name: 'Where Is My Money? Core Snapshot', included: true },
      { name: 'Production Recipes, Bookings & Cycle Tracking', included: true },
      { name: 'Customer Credit Book & Supplier Payables', included: true },
      { name: 'Gmail & Google Drive Export (PDF, Excel, Word)', included: true },
      { name: 'Up to 8 Staff Accounts & 2 Branches', included: true },
      { name: 'EXCELLENCE BOS WhatsApp Read Summaries', included: true },
      { name: 'Full AI Expansion & Cash Flow Simulator', included: false },
      { name: '5+ Multi-Branch Enterprise Controls', included: false }
    ]
  }
]

export const DEFAULT_PLATINUM_PROGRAM = {
  name: 'Platinum & Diamond Loyalty Program',
  requiredReferrals: 5,
  rewardTitle: '30% Discount Across All PYLARIX Products + 3 Months Complimentary Gold Access',
  description:
    'Invite fellow entrepreneurs to build resilient businesses on EXCELLENCE BOS. Once your verified referrals reach the target set by the Super Administrator, unlock Platinum/Diamond status automatically.',
  active: true
}

export const FAQ_ITEMS = [
  {
    q: 'What is EXCELLENCE BOS?',
    a: 'EXCELLENCE BOS (Excellence Business Operations System) by PYLARIX is a business operations platform designed to help businesses organize their daily activities, manage records, track cash across drawers, MoMo, and banks, and understand true financial performance.'
  },
  {
    q: 'Can I use EXCELLENCE BOS for free?',
    a: 'Yes. The Forever Free plan provides access to core business record keeping, the "Where Is My Money?" snapshot, and our 5 financial survival planning tools within defined usage limits.'
  },
  {
    q: 'Can I change my subscription plan?',
    a: 'Yes. Businesses can request an upgrade or downgrade between Forever Free, Bronze, Silver, and Gold at any time, subject to applicable billing and subscription policies.'
  },
  {
    q: 'What is the Break-Even Calculator?',
    a: 'It estimates the exact sales volume and revenue required to cover your fixed and variable operating costs, helping entrepreneurs plan rationally before starting or expanding a business.'
  },
  {
    q: 'What is Platinum / Diamond Membership?',
    a: 'Platinum / Diamond is a configurable loyalty and referral reward program managed by the Super Administrator. When you refer the required number of verified businesses to EXCELLENCE BOS, you earn exclusive rewards such as discounts on PYLARIX products and complimentary Gold access.'
  },
  {
    q: 'Can I use EXCELLENCE BOS on my phone?',
    a: 'Yes. EXCELLENCE BOS is engineered with a responsive Liquid Sapphire interface that adapts seamlessly across smartphones, tablets, laptops, and desktop monitors.'
  },
  {
    q: 'What happens if my subscription expires?',
    a: 'Our policy is to preserve all your business records safely and restrict only paid-tier capabilities until renewal—your historical data is never automatically deleted when a subscription lapses.'
  }
]

export const SEO_ARTICLES = [
  {
    slug: 'how-to-calculate-business-profit',
    title: 'How to Know Your Real Profit (Sales Are Not Profit)',
    category: 'Profit & Money',
    readTime: '5 min read',
    summary:
      'Cash in your drawer is not all profit. Learn how to remove buying cost, transport, spoiled items, and monthly bills to see what you really earned.',
    takeaways: [
      'Always add transport, moto, loading, and packaging to your product cost.',
      'Keep personal and home spending separate from business expenses.',
      'Subtract monthly bills (rent, salaries, power, internet) before counting profit.'
    ]
  },
  {
    slug: 'six-month-business-survival-reserve',
    title: 'How Much Money Your Business Needs for 6 Slow Months',
    category: 'Safety Planning',
    readTime: '6 min read',
    summary:
      'Many good businesses close only because they run out of cash during slow months. Use the simple Monthly Bills × 6 rule to stay safe.',
    takeaways: [
      'Add Rent + Salaries + Power + Internet to get your Monthly Fixed Cost.',
      'Multiply your Monthly Fixed Cost by 6 to know your Safety Savings goal.',
      'Do not buy extra equipment if it leaves you with less than 3 months of safety cash.'
    ]
  },
  {
    slug: 'manage-inventory-in-a-small-shop',
    title: 'How to Manage Shop Stock and Stop Dead Stock',
    category: 'Shop & Stock',
    readTime: '4 min read',
    summary:
      'Items sitting unsold on the shelf lock up your cash. Learn how to spot slow items, restock on time, and avoid expired goods.',
    takeaways: [
      'Write down the buying price, transport cost, and selling price for every item.',
      'Check items with zero sales in 30 days and discount them to turn them back into cash.',
      'Track expiry dates 60 days early for medicine, food, and beauty items.'
    ]
  },
  {
    slug: 'calculate-business-break-even-point',
    title: 'How Many Sales You Need Every Day to Cover Your Bills',
    category: 'Starting Out',
    readTime: '5 min read',
    summary:
      'Before renting a shop or buying stock, know the exact number of sales you need each day just to pay all your bills without losing money.',
    takeaways: [
      'Profit per Item = Selling Price minus Buying & Direct Cost.',
      'Monthly Sales Needed = Monthly Bills ÷ Profit per Item.',
      'Use the free ExBOS Break-Even Calculator to test your prices before you start.'
    ]
  },
  {
    slug: 'record-business-expenses-accurately',
    title: 'How to Track Expenses Across Cash, MoMo, and Bank',
    category: 'Cash Control',
    readTime: '4 min read',
    summary:
      'When business cash, MoMo, and bank money mix with personal spending, money disappears fast. Follow these simple daily habits.',
    takeaways: [
      'Use a separate business MoMo line instead of your personal phone number.',
      'Count your cash box every evening and compare it with your daily sales.',
      'Record every sale and expense right away on the Dashboard or ExBOS WhatsApp.'
    ]
  },
  {
    slug: 'choose-a-business-management-system',
    title: 'How to Pick the Right System for Your Type of Business',
    category: 'Business Growth',
    readTime: '5 min read',
    summary:
      'A bakery, a shop, a salon, and a farm all work differently. Pick a tool that matches how your business actually works every day.',
    takeaways: [
      'Choose the setup that fits your work: Make & Sell, Buy & Sell, Services, Farming, Food & Hotel, or Hybrid.',
      'Make sure it answers 3 daily questions: Did I make money today? Who owes me? What needs action?',
      'Make sure you can easily share reports as PDF, Excel, Word, or on Google Drive.'
    ]
  }
]

