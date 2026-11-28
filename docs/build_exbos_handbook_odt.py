#!/usr/bin/env python3
"""
Builds the official, professionally styled OpenDocument Text (.odt) and Markdown (.md)
User Handbook for EXCELLENCE Business Operating System (ExBOS):
  - /home/engineer/ExBos/docs/ExBOS_Complete_User_Handbook.odt
  - /home/engineer/ExBos/docs/ExBOS_Complete_User_Handbook.md
"""

import struct
import zipfile
from datetime import datetime, timezone
from pathlib import Path
from xml.sax.saxutils import escape

DOCS_DIR = Path("/home/engineer/ExBos/docs")
SHOTS_DIR = DOCS_DIR / "handbook_screenshots"
ODT_PATH = DOCS_DIR / "ExBOS_Complete_User_Handbook.odt"
MD_PATH = DOCS_DIR / "ExBOS_Complete_User_Handbook.md"


def get_png_dimensions(png_path: Path) -> tuple[int, int]:
    """Read (width_px, height_px) from a PNG header."""
    try:
        with open(png_path, "rb") as f:
            head = f.read(24)
            if len(head) >= 24 and head[:8] == b"\x89PNG\r\n\x1a\n":
                w, h = struct.unpack(">II", head[16:24])
                return max(1, w), max(1, h)
    except Exception:
        pass
    return 1280, 760


HANDBOOK_SECTIONS = [
    {
        "part": "PART 1 — INTRODUCTION TO EXCELLENCE BUSINESS OPERATING SYSTEM (ExBOS)",
        "intro": (
            "EXCELLENCE Business Operating System (ExBOS) is an all-in-one financial, inventory, point-of-sale (POS), "
            "multi-branch, tax compliance, and WhatsApp-connected operating system built specifically to help businesses "
            "survive, control leakage, understand their true cash position, and scale with discipline."
        ),
        "blocks": [
            {
                "heading": "1.1 Why ExBOS Exists: The Business Survival Mission",
                "paragraphs": [
                    "Across Africa and emerging markets, more than 70% of small and medium businesses struggle or close within their first three years — not because the owner lacks hard work or customers, but because of invisible financial leaks:",
                    "1. Confusing Total Sales Revenue with Spendable Cash (spending money that actually belongs to suppliers, tax authorities, or restocking).",
                    "2. Uncontrolled branch and staff operations (cashiers or branch managers changing prices, deleting sales records, or manipulating stock counts).",
                    "3. Unrecorded customer debts (credit sales forgotten in paper notebooks) and untracked fixed monthly obligations (employee salaries, shop rent, electricity, loan repayments).",
                    "4. Internet blackouts that freeze traditional cloud POS systems and cause lost sales.",
                    "ExBOS replaces scattered paper books, complex spreadsheets, and fragile POS tools with one unified, offline-capable command center that works on any phone, tablet, or computer — and connects directly with WhatsApp."
                ],
                "images": [
                    {
                        "file": "01_public_landing_desktop_en.png",
                        "mode": "desktop",
                        "caption": "Figure 1.1 (Desktop View) — EXCELLENCE Business Operating System (ExBOS) Public Platform in English"
                    },
                    {
                        "file": "02_public_landing_desktop_rw.png",
                        "mode": "desktop",
                        "caption": "Figure 1.2 (Desktop View) — ExBOS Complete Bilingual Interface in Ikinyarwanda (KIN)"
                    },
                    {
                        "file": "03_signin_desktop.png",
                        "mode": "desktop",
                        "caption": "Figure 1.3 (Desktop View) — Secure Business Owner & Branch Manager Sign-In Portal"
                    },
                    {
                        "file": "04_signin_mobile.png",
                        "mode": "mobile",
                        "caption": "Figure 1.4 (Mobile Responsive View) — ExBOS Mobile Sign-In Screen on Smartphone"
                    },
                ],
            },
            {
                "heading": "1.2 Who Uses ExBOS Inside a Company?",
                "table": {
                    "headers": ["User Role", "Primary Responsibility", "What They Can Access in ExBOS"],
                    "rows": [
                        [
                            "Business Owner (Main HQ Executive)",
                            "Overall company strategy, capital control, branch creation, manager supervision, tax compliance, and profit inspection.",
                            "Full access to all branches, 'Where Is My Money?', RRA Tax Center, Monthly Payroll & Break-Even, Branch Manager lifecycle controls (Assign, Edit, Deactivate, Activate, Delete), Multi-Item Stock Dispatch, and the Executive Multi-Branch Intelligence Inspector."
                        ],
                        [
                            "Branch Manager / Supervisor",
                            "Day-to-day operations of one assigned branch (or Main HQ counter).",
                            "Locked strictly to their assigned branch. Cannot switch into Main HQ or view other branches. Governed by granular Owner permissions (Standard Manager or Full Supervisor)."
                        ],
                        [
                            "Sales-Only Cashier (HQ-Issued Stock Mode)",
                            "Recording customer sales and opening/closing daily cashier shifts using stock dispatched by Main HQ.",
                            "Can ONLY record sales at HQ's locked selling price. Cannot add products, cannot import CSV, cannot edit products or stock quantities, cannot change selling prices, cannot delete records, and cannot view HQ cost/profit margins."
                        ],
                    ],
                },
            },
        ],
    },
    {
        "part": "PART 2 — REAL BUSINESS PROBLEMS & HOW ExBOS SOLVES THEM (PROBLEM -> SOLUTION GUIDE)",
        "intro": (
            "Before exploring each button on the screen, use this quick Problem-to-Solution guide to see how ExBOS resolves "
            "the daily challenges faced by business owners."
        ),
        "blocks": [
            {
                "heading": "2.1 Complete Problem & Solution Matrix",
                "table": {
                    "headers": ["Real Business Problem", "ExBOS Solution & Module", "Step-by-Step How It Works"],
                    "rows": [
                        [
                            "Problem 1: 'I sold a lot this month, but my cash drawer is empty. Where did my money go?'",
                            "Overview -> Where Is My Money? & Spendable Cash Card",
                            "ExBOS separates Total Revenue from Spendable Cash. It shows exactly how much of your money is sitting in Cash in Hand, MTN MoMo / Airtel Money, Bank Accounts, unsold Stock on Shelves, or unpaid Customer Debts — and subtracts what you owe suppliers."
                        ],
                        [
                            "Problem 2: 'My branch manager or cashier changes prices, deletes sales, or adds fake stock.'",
                            "Settings -> Branch Management -> Security & Permissions (Sales-Only Cashier Mode)",
                            "In 1 click, the Owner selects 'Sales-Only Cashier (HQ Issues Stock)'. ExBOS immediately hides Add Product, Edit Product, Delete Product, and CSV Import for that manager, and locks the Selling Price input at checkout. If a manager left the company, the Owner clicks 'Deactivate' or 'Delete Manager' to cut off their Web and WhatsApp access immediately."
                        ],
                        [
                            "Problem 3: 'I want to give stock from Main HQ to a branch and inspect their stock, low stock, and profit without switching into their branch.'",
                            "Settings -> Branch Management -> Tab 2: Branch Stock, Profit & Activity Inspector",
                            "The Owner dispatches multiple products from Main HQ to the branch with handover notes, then opens Tab 2 to inspect that branch's live product stock, quantity, cost/retail valuation, low-stock alerts, most-bought products today, chronological action history (with Day, Date & Time), and side-by-side profit comparison graphs filtered by Period and Day of Week (Monday–Sunday)."
                        ],
                        [
                            "Problem 4: 'My internet connection dropped while customers are waiting to buy — or I see Failed to Fetch errors.'",
                            "Offline-First Reactive Engine & Local Salted SHA-256 Auth/PIN Verifier",
                            "When offline, adding a product, recording a sale, logging an expense, opening a cashier shift, or importing CSV updates the screen in 0ms and saves to your device (IndexedDB + localStorage) with zero 'Failed to fetch' errors. Even Owner PIN branch unlock and returning sign-in work offline. Once internet returns, ExBOS syncs everything to MongoDB automatically."
                        ],
                        [
                            "Problem 5: 'I don't know if my sales profit this month is enough to pay my workers' salaries and shop rent — or if I can afford to increase an employee's salary and whether their work actually earned their salary.'",
                            "Expenses -> Monthly Payroll, Fixed Bills, Break-Even Engine, Salary Raise Simulator & Salary vs. Work Scorecard",
                            "Register your employees' monthly salaries and fixed bills (Shop Rent, Electricity, Water, Internet, Loan Repayments). ExBOS evaluates your Rent Burden % and Payroll Burden % against live Gross Profit, simulates any proposed salary increase or new hire (showing exact Extra Monthly & Daily Sales required to fund it), and grades every employee on a Salary vs. Work Scorecard (Sales Count, Active Days Worked, Profit Earned, and Return Multiplier such as 2.5x) to show who truly earned their salary and who qualifies for a raise."
                        ],
                        [
                            "Problem 6: 'Products run out of stock on the shelf without me or my branch manager realizing.'",
                            "Automatic Bilingual Out-of-Stock WhatsApp Alerts + Low-Stock Radar",
                            "The moment a sale brings any product's stock down to 0 units, ExBOS automatically sends an instant WhatsApp Out-of-Stock Alert (in English or Kinyarwanda) to BOTH the Business Owner and the assigned Branch Manager."
                        ],
                        [
                            "Problem 7: 'RRA tax filing arrives and I have multiple branches — some using HQ's TIN and some with their own branch TIN.'",
                            "Reports / Settings -> RRA Tax & VAT Compliance Center",
                            "Turn on RRA Tax Tracking to automatically split 18% VAT on every sale and purchase, record Customer TIN and EBM Invoice Numbers, choose 'Inherit Main HQ TIN' or 'Separate Branch TIN' per branch, view per-branch tax breakdowns, and export RRA-ready Excel/CSV declarations."
                        ],
                        [
                            "Problem 8: 'Customers take goods on credit (dette) and delay paying back.'",
                            "Customers -> Unpaid Customers & 1-Click WhatsApp Reminders",
                            "ExBOS lists every customer with an outstanding balance and lets you send a polite, itemized WhatsApp payment reminder with 1 click, or record partial debt settlements that automatically update your cash flow."
                        ],
                    ],
                },
            }
        ],
    },
    {
        "part": "PART 3 — THE 6 SPECIALIZED BUSINESS ARCHITECTURES IN ExBOS",
        "intro": (
            "When you register or configure your business in ExBOS, the dashboard adapts its terminology, KPIs, and workflows "
            "to match your exact industry model:"
        ),
        "blocks": [
            {
                "heading": "3.1 Choosing Your Business Model",
                "table": {
                    "headers": ["Architecture ID & Name", "Who It Is Built For", "Specialized Workspace Modules Included"],
                    "rows": [
                        [
                            "01 · Buy & Sell (Retail & Wholesale Trading)",
                            "Shops, supermarkets, pharmacies, hardware stores, electronics dealers, cosmetics, boutiques, and wholesale distributors.",
                            "Overview, Products & Stock Lines (Batch/Expiry/IMEI/Wholesale tiers), Sales & Thermal Receipts, Purchases & Returns, Customers & Debts, Suppliers, Expenses & Payroll Break-Even, Reports & RRA Tax Center."
                        ],
                        [
                            "02 · Make & Sell (Manufacturing & Production)",
                            "Bakeries, carpentry workshops, tailoring/garments, soap/cosmetics makers, brick makers, and agro-processors.",
                            "Raw Materials Inventory, Production Batch Costing & Yield Calculator, Finished Goods Stock, Sales Orders, Waste/Scrap Tracking, and True Unit Production Margin."
                        ],
                        [
                            "03 · Services (Service Providers & Agencies)",
                            "Hair/beauty salons, repair workshops, clinics, consulting firms, cleaning agencies, IT services, and transport fleets.",
                            "Service Catalog, Jobs & Bookings Schedule, Staff Commissions & Technician Tracking, Consumables Used per Job, Client Invoicing, and Service Profit Margins."
                        ],
                        [
                            "04 · Agriculture (Livestock & Crop Farming)",
                            "Dairy farms, poultry farms, piggery/cattle ranches, crop farmers, and agribusiness cooperatives.",
                            "Individual & Group Livestock Registry (Ear Tag, Breed, Sex, Weight, Pregnancy/Breeding Countdown), Daily Feeding Logs, Vet Health & Mortality Tracking, Farm Production (Milk, Eggs, Harvest), and True Raising Cost vs. Market Sale Profit."
                        ],
                        [
                            "05 · Food & Hospitality (Restaurants, Bars & Hotels)",
                            "Restaurants, cafes, bars, lodges, guesthouses, and hotels.",
                            "Menu Items & Recipe Ingredient Costing, Kitchen & Bar Orders, Dining Tables, Hotel Rooms & Guest Check-In/Folio Billing, Ingredients Stock, and Daily Food/Beverage Margin."
                        ],
                        [
                            "06 · Hybrid Business (Multi-Activity Enterprise)",
                            "Businesses combining two or more activities (e.g., an Electronics Shop that both sells phones AND runs a repair service workshop).",
                            "Unified Hybrid Catalog (Products + Services), Mixed Sales Checkout Drawer, Cross-Activity Profit Breakdown, and Consolidated Multi-Branch Financial Intelligence."
                        ],
                    ],
                },
                "images": [
                    {
                        "file": "05_register_architectures_desktop.png",
                        "mode": "desktop",
                        "caption": "Figure 3.1 (Desktop View) — ExBOS Business Registration & 6 Specialized Architecture Selector"
                    },
                ],
            }
        ],
    },
    {
        "part": "PART 4 — COMPLETE TOUR OF THE ExBOS DASHBOARD & OVERVIEW CARDS",
        "intro": (
            "This section explains every bar, icon, card, and chart you see the moment you sign in to the ExBOS Dashboard."
        ),
        "blocks": [
            {
                "heading": "4.1 The Top Navigation Bar (Header Controls)",
                "paragraphs": [
                    "At the very top of your dashboard, you have quick global controls that stay accessible from any screen:",
                    "• Active Branch Switcher Pill: Shows which branch you are currently viewing (e.g., 'Main HQ' or 'Remera Branch'). The Business Owner can switch branches here (or lock Main HQ with an Owner Security PIN so staff cannot switch into HQ).",
                    "• Live Global Search Bar: Instantly filters records, products, sales, customers, or suppliers by name, SKU, barcode, or phone number.",
                    "• Sync Status Pill & Popover ('Synced' / 'Offline' / 'Pending Sync'): Shows your live connection state. Clicking it opens the Sync Status Popover showing how many offline actions are queued, the last synced timestamp, and a 'Sync Now' button.",
                    "• Privacy Eye Toggle (Hide/Show Financials): Masks all sensitive RWF numbers on screen with '••••••' when a customer or visitor is standing near your screen.",
                    "• Language Selector (EN / RW): Switches the entire ExBOS interface instantaneously between English and Ikinyarwanda.",
                    "• Theme Toggle (Dark / Light): Switches between the signature ExBOS Sapphire Dark theme and High-Contrast Daylight mode.",
                    "• Owner Notification Bell: Alerts the Business Owner in real time when a Branch Manager activates their invite link, edits/deletes a product, or closes a cashier shift with a cash shortage."
                ],
            },
            {
                "heading": "4.2 The Dashboard Overview — Every KPI Card Explained in Detail",
                "paragraphs": [
                    "When you open 'Overview' (the home screen of your dashboard), ExBOS presents your business health at a glance through six primary financial cards and four deep intelligence panels:"
                ],
                "table": {
                    "headers": ["Overview Card / Panel", "What It Measures", "How to Read It & Business Decision to Take"],
                    "rows": [
                        [
                            "Card 1: Monthly Revenue (Total Sales Inflow)",
                            "Total value of all sales recorded in the current month (RWF).",
                            "Shows your top-line selling activity. Remember: Revenue is NOT profit and NOT spendable cash — never spend straight from this number without checking Card 2 and Card 3."
                        ],
                        [
                            "Card 2: Net Profit (True Earnings)",
                            "Revenue minus Cost of Goods Sold (purchase cost of items sold) minus Operating Expenses.",
                            "This is what your business actually earned. If Revenue is high but Net Profit is low or negative, either your selling prices are too close to your buying cost or your daily expenses are too high."
                        ],
                        [
                            "Card 3: Spendable Cash ('Safe Cash You Can Spend')",
                            "Liquid cash currently available after setting aside money owed to suppliers and operating commitments.",
                            "Check this card BEFORE withdrawing money for personal use or buying non-essential items. It protects you from accidentally spending supplier or restock capital."
                        ],
                        [
                            "Card 4: Stock Value (Inventory Valuation)",
                            "Total monetary value of all unsold products currently sitting in your inventory.",
                            "If Stock Value keeps rising while Spendable Cash drops, too much of your cash is trapped in slow-moving stock on the shelves."
                        ],
                        [
                            "Card 5: Customers Owe Me (Unpaid Customer Debts)",
                            "Total unpaid balance from credit or partial-payment sales given to customers.",
                            "Click through to the Customers module to send 1-click WhatsApp reminders and collect this cash back into your till."
                        ],
                        [
                            "Card 6: I Owe Suppliers (Unpaid Purchases)",
                            "Total unpaid balance you owe to wholesalers or suppliers for goods received on credit.",
                            "Helps you plan upcoming supplier payments before your credit due dates expire."
                        ],
                        [
                            "Panel A: 'Where Is My Money?' Visual Breakdown",
                            "Live breakdown of where every Franc of your business capital is located right now.",
                            "Shows exact amounts in: (1) Cash in Hand / Main Till, (2) MTN MoMo / Airtel Money, (3) Bank Accounts, (4) Stock on Shelves, and (5) Owed by Customers."
                        ],
                        [
                            "Panel B: Cash Flow Curve Chart (Money In vs. Money Out)",
                            "Interactive daily/monthly curve comparing Cash Inflows (emerald/sapphire) against Cash Outflows (rose).",
                            "Hover or tap any day/month point to see exact Money In, Money Out, and Net Cash Flow."
                        ],
                        [
                            "Panel C: Multi-Branch Performance & Activity Pulse Heatmap",
                            "GitHub-style daily activity grid + Best Performing Branch trophy + 4-tab view (Both, Pulse Grid, Revenue Bars, Profit & Margin Table).",
                            "Lets the Business Owner see which days of the year had the highest sales intensity and which branch leads the company."
                        ],
                        [
                            "Panel D: Recent Executions & Quick Action Strip",
                            "Latest sales, purchases, and expenses + 1-click '+ New Sale', '+ New Product', '+ New Purchase', '+ New Expense' buttons.",
                            "Allows immediate transaction entry right from the Overview screen."
                        ],
                    ],
                },
                "images": [
                    {
                        "file": "06_dashboard_overview_desktop.png",
                        "mode": "desktop",
                        "caption": "Figure 4.1 (Desktop View) — ExBOS Live Dashboard Overview, 6 Executive KPI Cards & Top Navigation Bar"
                    },
                    {
                        "file": "07_dashboard_overview_mobile.png",
                        "mode": "mobile",
                        "caption": "Figure 4.2 (Mobile Responsive View) — ExBOS Dashboard Overview & KPI Cards on Mobile Phone"
                    },
                    {
                        "file": "08_cash_flow_curve_desktop.png",
                        "mode": "desktop",
                        "caption": "Figure 4.3 (Desktop View) — Cash Flow Curve Chart Comparing Money In vs. Money Out"
                    },
                    {
                        "file": "09_cash_flow_curve_mobile.png",
                        "mode": "mobile",
                        "caption": "Figure 4.4 (Mobile Responsive View) — Mobile Cash Flow Curve & Recent Executions Feed"
                    },
                ],
            },
        ],
    },
    {
        "part": "PART 5 — STEP-BY-STEP USER GUIDE FOR EVERY DASHBOARD MODULE",
        "intro": (
            "Follow these step-by-step instructions to perform every daily operation in ExBOS on desktop or mobile."
        ),
        "blocks": [
            {
                "heading": "5.1 Module 1: Products & Stock (Catalog, Stock Lines, Categories & Bulk CSV Import)",
                "paragraphs": [
                    "The Products module organizes your entire catalog into four sub-views: All Products, Stock (Batch & Expiry Valuation), Low Stock, and Categories.",
                    "• Mobile Responsive Product Cards: On mobile phones, ExBOS automatically displays products as clean vertical cards (showing Stock Left, Selling Price, Purchase Cost, Stock Value, Status Badge, and View/Edit/Delete buttons) so you never have to scroll horizontally.",
                    "• Floating Quick-Action Bar: When scrolling through long product lists (100+ items), the '+ Add Product', 'Import CSV', and 'Receive Stock' buttons float at the bottom-right corner so they are always 1 tap away.",
                    "Step-by-Step: How to Add a Single Product:",
                    "1. Open Products (or tap the floating '+ Add Product' button).",
                    "2. Enter the Product Name, Category (or create a new Category inline), Unit (piece, box, kg, liter, pack), and optional SKU / Barcode (you can tap the camera icon to scan a physical barcode).",
                    "3. Enter the Purchase Cost (RWF), Retail Selling Price (RWF), Current Stock Quantity, and Low-Stock Alert threshold (e.g., 5 units).",
                    "4. Optional Advanced Retail Fields: Enter Wholesale Price (RWF) & Wholesale Minimum Quantity (for bulk buyers), Batch Number & Expiry Date (for pharmacies/food/cosmetics), or Serial / IMEI Numbers (for phones/electronics).",
                    "5. Click 'Save Product'. The product appears immediately in your table/cards — even if you are offline!",
                    "Step-by-Step: How to Import 100–500 Products from Excel / CSV:",
                    "1. In Products, click 'Import Products from Excel / CSV' (or the floating 'Import CSV' button).",
                    "2. Click 'Download CSV Template' to get the ready-to-fill columns (title, sku, category, unit, purchasePriceRWF, sellingPriceRWF, wholesalePriceRWF, wholesaleMinQty, quantity, lowStockAlert, batchNumber, expiryDate, serialNumbers).",
                    "3. Upload your filled CSV file, review the preview table, and click 'Import'. ExBOS deduplicates matching SKUs automatically and works both online and offline.",
                    "Step-by-Step: How to Delete or Edit a Product:",
                    "1. Click the Edit (pencil) icon on any product row/card to update its price, stock, or details.",
                    "2. Click the Delete (trash) icon and confirm in the popup dialog to permanently remove the product from all catalog buckets."
                ],
                "images": [
                    {
                        "file": "10_products_table_desktop.png",
                        "mode": "desktop",
                        "caption": "Figure 5.1 (Desktop View) — Products & Stock Inventory Table with Live Valuation & Status Badges"
                    },
                    {
                        "file": "11_products_cards_mobile.png",
                        "mode": "mobile",
                        "caption": "Figure 5.2 (Mobile Responsive View) — Zero-Horizontal-Scroll Mobile Product Cards & Live Search"
                    },
                    {
                        "file": "12_add_product_modal_desktop.png",
                        "mode": "desktop",
                        "caption": "Figure 5.3 (Desktop View) — Add New Product Modal with Cost, Selling Price & Low-Stock Threshold"
                    },
                    {
                        "file": "13_add_product_modal_mobile.png",
                        "mode": "mobile",
                        "caption": "Figure 5.4 (Mobile Responsive View) — Add New Product & Inline Category Creation on Mobile"
                    },
                ],
            },
            {
                "heading": "5.2 Module 2: Sales, Cashier Shifts & Thermal POS Receipts",
                "paragraphs": [
                    "Step-by-Step: How to Record a Sale:",
                    "1. Open Sales and click '+ New Sale' (or tap the floating 'New Sale' button).",
                    "2. Select the Product from the searchable dropdown (or scan its barcode with your camera). ExBOS displays the live available stock.",
                    "3. Choose Retail Price or Wholesale Price tier (if the product has wholesale pricing) and enter the Quantity sold. Note: If the user is a Branch Manager in Sales-Only / Locked-Price mode, the Selling Price per unit is locked by Main HQ.",
                    "4. Select the Payment Method (Cash, MTN MoMo, Airtel Money, Bank Transfer) and Payment Status (Paid in Full, Partial Payment, or Credit / Unpaid).",
                    "5. Optional: Enter Customer Name, Customer Phone (for WhatsApp receipts/reminders), Customer TIN, and EBM Invoice Number.",
                    "6. Click 'Complete Sale'. ExBOS automatically deducts the sold quantity from stock, updates Overview Revenue & Net Profit, and triggers an automatic WhatsApp Out-of-Stock alert if stock reaches 0.",
                    "Step-by-Step: How to Print a 58mm / 80mm Thermal Receipt or A4 Invoice:",
                    "• Immediately after saving a sale (or by clicking 'View / Print' on any sale row), choose '58mm Thermal Receipt', '80mm Thermal Receipt', or 'A4 Invoice / Download PDF', or send the receipt directly to the customer on WhatsApp.",
                    "Step-by-Step: How to Open & Close a Cashier Shift (Daily Z-Report):",
                    "1. In Sales, click 'Cashier Shift & Z-Report' (or the floating 'Shift Z-Report' button).",
                    "2. At the start of the day, enter your Opening Drawer Float (RWF) and click 'Open Shift'.",
                    "3. At closing time, count the physical cash in your drawer, enter 'Actual Counted Cash in Drawer (RWF)', and click 'Close Shift'.",
                    "4. ExBOS compares Counted Cash against Expected Cash (Opening Float + Cash Sales - Cash Expenses), prints an 80mm Z-Report, and silently alerts the Business Owner on WhatsApp if there is a cash shortage."
                ],
                "images": [
                    {
                        "file": "14_sales_ledger_desktop.png",
                        "mode": "desktop",
                        "caption": "Figure 5.5 (Desktop View) — Sales Ledger, Revenue Summary & Transaction Actions"
                    },
                    {
                        "file": "15_record_sale_modal_desktop.png",
                        "mode": "desktop",
                        "caption": "Figure 5.6 (Desktop View) — Record New Sale Modal with Automatic Stock Deduction & Payment Tracking"
                    },
                ],
            },
            {
                "heading": "5.3 Module 3: Purchases, Stock Receiving & Purchase Returns",
                "paragraphs": [
                    "1. Open Purchases and click '+ New Purchase' (or '+ Receive Stock' inside Products -> Stock).",
                    "2. Select the existing product to restock (or type a new item), enter Quantity Received, Unit Cost (RWF), Supplier Name & Phone, optional Expiry Date, and Payment Status (Paid in Full, Partial, or Unpaid Credit).",
                    "3. Saving the purchase automatically increases your product's stock quantity and logs any unpaid balance under 'I Owe Suppliers'.",
                    "4. If defective or damaged goods must be returned to a supplier, switch to the 'Purchase Returns' sub-page to record the return and automatically adjust stock and supplier debt."
                ],
            },
            {
                "heading": "5.4 Module 4 & 5: Customers (Debt Recovery) & Suppliers (Payables)",
                "paragraphs": [
                    "• Customers Module: Tracks your customer directory, total purchase history, and outstanding credit balances. At the top of Customers and Sales, the 'Unpaid Customers & WhatsApp Reminders' panel lets you click 'Send WhatsApp Reminder' to message any debtor with their exact balance owed.",
                    "• Suppliers Module: Tracks all vendors, their phone numbers, what products they supply, and any unpaid supplier invoices."
                ],
            },
            {
                "heading": "5.5 Module 6: Expenses, Monthly Payroll, Rent, Salary Raise Simulator & Salary vs. Work Scorecard",
                "paragraphs": [
                    "The Expenses module manages both daily variable expenses (transport, packaging, repairs) AND your fixed monthly commitments, affordability diagnostics, salary raise simulations, and staff productivity measurement:",
                    "1. Daily Expense: Click '+ New Expense', enter title, category, amount (RWF), and payment method. (If a branch has a Max Single Expense Limit set by Main HQ, expenses above that cap are blocked for Branch Managers.)",
                    "2. Owner Take-Home Income Waterfall Banner ('What Remains for the Business Owner After Paying Workers, Rent & Expenses'): Shown right at the top of both Overview and Expenses so the Business Owner sees in 1 glance what money actually remains after every deduction:",
                    "  - Step 1: Total Sales (all money received from customers) -> Step 2: minus Stock Cost (= Gross Profit) -> Step 3: minus Staff Salaries (all employee wages) -> Step 4: minus Rent & Fixed Bills (shop rent, electricity, water, internet) -> Step 5: minus Daily Expenses (transport, packaging, repairs) -> Step 6: = Remains for Owner (the true bottom-line income left for the Business Owner to keep or reinvest).",
                    "3. Expense & Salary Affordability Diagnostic Strip ('Can My Income Handle My Rent & Salaries?'): Right below the Break-Even progress bar and Owner Income Waterfall, ExBOS evaluates three live health indicators against your Month-to-Date Gross Profit:",
                    "  - Rent & Fixed Bills Burden (% of Gross Profit): Marks your rent and bills as 'Safe & Covered' (<= 25% of profit), 'Heavy Burden' (26%–45%), or 'Over-Burdened' (> 45% or exceeding monthly profit).",
                    "  - Payroll & Salaries Burden (% of Gross Profit): Marks your total staff salaries as 'Healthy Payroll' (<= 35% of profit), 'Tight Payroll' (36%–55%), or 'Over-Extended' (> 55%).",
                    "  - Safe Salary Raise Capacity: Calculates the maximum additional monthly salary (+X RWF/mo) your business can safely add right now while preserving a 30% owner profit safety reserve.",
                    "3. Sub-Tab 1 — Employees & Salaries: Click '+ Add Employee' to register a staff member's name, role, phone, and monthly salary (RWF). Each employee card displays a live 'Work Return: X.Xx' badge showing how many times their work has earned back their salary this month, plus 'Pay Salary' (full or partial payment) and 'Adjust Salary' (to edit or increase their monthly salary).",
                    "4. Sub-Tab 2 — Rent & Fixed Bills: Click '+ Add Rent / Bill' to register Shop Rent, Electricity & Water, Internet, Security, Taxes, or Loan Repayments, and click 'Pay Bill' or 'Edit Bill' anytime.",
                    "5. Sub-Tab 3 — Salary Raise & New Expense Affordability Simulator: Before agreeing to add money to an employee's salary or hiring a new worker, open this tab:",
                    "  - Select an existing employee (or '+ New Employee Hire / New Monthly Expense') and enter the 'Additional Monthly Money to Add (RWF)' (for example, +30,000 RWF).",
                    "  - ExBOS immediately displays: (a) Salary Before -> After, (b) Net Monthly Profit Impact (Before -> After), (c) Extra Monthly Sales Required to Earn It (based on your real profit margin %), and (d) Extra Daily Sales Target (+X RWF/day) required from staff work.",
                    "  - If approved, click 'Apply New Salary' to update the employee's monthly salary commitment in 1 click (works both online and offline).",
                    "6. Sub-Tab 4 — Staff & Branch Salary vs. Work & Profit Scorecard: Measures whether each employee's actual monthly work earned the salary you pay them:",
                    "  - Displays each employee's assigned branch, Monthly Salary, Sales Count, Active Days Worked, Gross Profit Earned for the business, and Salary Return Multiplier (Profit Earned / Monthly Salary).",
                    "  - Grades each employee as 'Earned Salary + Raise Eligible' (>= 2.5x salary generated in profit, with a recommended safe performance raise pool), 'Salary Earned & Covered' (1.0x–2.49x), or 'Salary Not Yet Earned' (< 1.0x, showing the exact profit deficit), plus a 1-click 'Simulate Raise' button."
                ],
            },
            {
                "heading": "5.6 Module 7: Reports & RRA Tax / VAT Compliance Center",
                "paragraphs": [
                    "• Executive Reports: Generate and export Profit & Loss (P&L) Statements, Sales Trends, Stock Valuation Reports, Customer Debt Schedules, and Supplier Debt Schedules in PDF, Excel, Word, or CSV.",
                    "• RRA Tax & VAT Center: Designed for Rwanda Revenue Authority compliance:",
                    "  1. Toggle 'Enable RRA Tax Tracking' ON in Tax Profile Settings.",
                    "  2. Enter your Company TIN, Tax Regime (VAT 18% Registered, Flat Tax, or 3% Turnover), and EBM Device Serial.",
                    "  3. Multi-Branch TIN Modes: Choose 'Inherit Main HQ TIN' (all branches report under one company TIN) or 'Separate Branch TIN' (assign individual TINs to specific branches).",
                    "  4. View live Output VAT (on sales), Input VAT (on purchases), Net VAT Payable to RRA, and the Per-Branch Tax Breakdown table, and click 'Export RRA Excel / CSV' for tax filing."
                ],
                "images": [
                    {
                        "file": "16_profit_and_loss_report_desktop.png",
                        "mode": "desktop",
                        "caption": "Figure 5.7 (Desktop View) — Executive Profit & Loss (P&L) Statement & Financial Breakdown"
                    },
                ],
            },
            {
                "heading": "5.7 Module 8: Settings & Multi-Branch Executive Control Center",
                "paragraphs": [
                    "Open Settings -> Branch Management to control all locations and managers from two dedicated tabs:",
                    "TAB 1: Manage Branches, Managers & Stock Dispatch",
                    "• Create a Branch: Enter Branch Name and Location and click '+ Create Branch'.",
                    "• Assign a Branch Manager (Including Main HQ): Click the green User+ icon on any branch card (including Main HQ) to generate a single-use 7-day setup link (or assign credentials directly) and share it via WhatsApp or Email.",
                    "• Edit, Deactivate (Cut Off), Activate, or Delete an Existing Manager: Every branch card with a manager displays quick lifecycle buttons:",
                    "  - 'Edit Manager': Update their name, email, phone, or reset their password.",
                    "  - 'Deactivate' / 'Activate': Immediately cut off a manager's Web session and WhatsApp POS access (shows 'Deactivated / Cut Off' badge), or restore them in 1 click.",
                    "  - 'Delete Manager': Permanently remove a departed manager's account from the branch while preserving all historical branch sales.",
                    "• Configure Branch Security & Sales-Only Permissions: Click the Shield icon on any branch card to choose a 1-click preset:",
                    "  - 'Sales-Only Cashier (HQ Issues Stock)': Manager can ONLY record sales at HQ's locked prices; cannot add, import, edit, or delete products or records.",
                    "  - 'Standard Branch Manager' or 'Full Branch Supervisor', plus custom toggles and Max Single Expense Limit (RWF).",
                    "• Multi-Item Stock Dispatch from Main HQ: Click the Package icon on any branch card to select multiple Main HQ products, add quantities to a Dispatch Batch with a handover note, and transfer stock atomically while logging the handover history.",
                    "TAB 2: Branch Stock, Profit & Activity Inspector (Zero Branch-Switching & Zero Horizontal Scroll on Mobile)",
                    "• Zero-Scroll Mobile Layout: On mobile phones, the Branch Selector renders as a clean 2-column grid (no sideways scrolling), Period and Day of Week render as labeled dropdowns, KPI cards render in a compact 2x2 grid, and sub-views are organized into a 3-tab segmented switcher with 8-item-per-page pagination.",
                    "• Compare All Branches Mode (3 Sub-Tabs — Comparison Graph | Branch Cards | Top Products): View the company-wide summary strip (#1 Most Profitable Branch, Total Company Net Profit, Total Stock Valuation, Low-Stock Alerts), the visual Branch Performance Comparison Bar Graph (switchable by Net Profit, Sales Revenue, Stock Valuation, or Units Sold), side-by-side branch comparison cards (each featuring an expandable 'View Top 5 / Top 10 / All Sold Products' drawer under #1 Best Product), and the Cross-Branch Top Products Matrix.",
                    "• Single-Branch Deep Inspector Mode (3 Sub-Tabs — Branch Stock | Most Bought | Action History): Click any branch button (or 'Inspect Deep') to view that branch's 4 KPI cards, full Branch Product Stock & Valuation Ledger (filterable by All, Low Stock, Out of Stock, Top Performers, paginated 8 per page), Most Bought Products leaderboard (switchable between Top 5, Top 10, and All Sold), and the Chronological Action & Activity History Timeline showing exact Day of Week, Date, Time, Actor, and Action.",
                    "• Combined Time Period & Day-of-Week Filters: Filter everything by 'Today', 'Last 7 Days', 'This Month', or 'All Time' AND by specific days of the week ('All Days', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday')."
                ],
                "images": [
                    {
                        "file": "17_multi_branch_center_desktop.png",
                        "mode": "desktop",
                        "caption": "Figure 5.8 (Desktop View) — Multi-Branch Performance Pulse Heatmap & Executive Branch Control"
                    },
                    {
                        "file": "18_settings_administration_desktop.png",
                        "mode": "desktop",
                        "caption": "Figure 5.9 (Desktop View) — Workspace Settings, Security & Account Administration"
                    },
                ],
            },
            {
                "heading": "5.8 How the Business Owner Sits Above Main HQ, the HQ Manager & All Branch Managers (3-Level Command Structure)",
                "paragraphs": [
                    "A common question for growing multi-branch businesses is: 'If Main Headquarters (Main HQ) also has its own HQ Manager running daily operations, where does the Business Owner go when they log in, and how does the Owner sit over all branches?'",
                    "In ExBOS, the Business Owner and the HQ Manager do NOT share the same seat. Even when Main HQ has a dedicated HQ Manager, the Business Owner sits in a Master Executive Command Layer ABOVE every branch (including Main HQ):",
                    "1. Level 1 — The Business Owner (Master Executive Seat Above All Branches):",
                    "  - When the Business Owner logs in with their master email and password, they are recognized with 'role: Owner' and are NEVER locked inside a single branch.",
                    "  - The Owner has two ways to oversee the entire company at any moment:",
                    "    (a) Mode A — Consolidated 'Compare All Branches' Command Center: In Settings -> Branch Management -> Compare All Branches, the Owner sees Main HQ, Branch #2, and Branch #3 side-by-side on one screen: total company revenue and net profit, which branch leads today or this month, Top 5 / Top 10 / All Sold Products per branch, low-stock alerts, and the Staff & Branch Salary vs. Work Scorecard.",
                    "    (b) Mode B — 1-Click Live Branch Teleport ('Switch'): Using the Top-Bar Branch Switcher (or the 'Switch' button on any branch card), the Owner can jump into Main HQ, Bugesera, or Kigali Enterprise in 1 click to inspect live stock, sales, expenses, or dispatch inventory between HQ and branches.",
                    "2. Level 2A — The Main HQ Branch Manager (Dedicated Floor Manager for Main HQ):",
                    "  - If the Business Owner hires an HQ Manager to run daily sales and stock at the Headquarters shop/office (by clicking the green 'Assign Manager' button on the MAIN HQ card), that HQ Manager logs in with their own separate email and password.",
                    "  - The HQ Manager lands strictly inside Main HQ to record HQ sales, receive HQ stock, and log daily HQ operational expenses under the exact permissions ticked by the Owner.",
                    "  - The HQ Manager CANNOT switch into other regional branches, CANNOT alter the Owner's account or branch structure, and every action they take is logged in the Silent Action History Audit Trail.",
                    "3. Level 2B & 2C — Regional Branch Managers (Branch #2, Branch #3, etc.):",
                    "  - Each regional Branch Manager logs in with their own assigned credentials and is locked strictly inside their assigned branch.",
                    "  - They have zero visibility into Main HQ or other branches, cannot delete sales or lower HQ-locked prices when HQ Lock is active, and their monthly work output is automatically measured against their monthly salary in the Owner's Salary vs. Work Scorecard."
                ],
                "table": {
                    "headers": [
                        "Capability / Access Level",
                        "Business Owner (Sits Above All Branches)",
                        "HQ Manager (Assigned to Main HQ Branch)",
                        "Regional Branch Manager (e.g. Branch #2)"
                    ],
                    "rows": [
                        [
                            "Login Account",
                            "Owner's Master Email & Password",
                            "HQ Manager's Own Email & Password",
                            "Branch Manager's Own Email & Password"
                        ],
                        [
                            "Where They Land on Login",
                            "Master Executive Command (Unrestricted Top-Bar Branch Switcher + Compare All Branches)",
                            "Locked strictly inside Main HQ daily operations",
                            "Locked strictly inside their assigned regional branch"
                        ],
                        [
                            "Can Switch to Other Branches?",
                            "YES — 1-click switching across Main HQ and every branch",
                            "NO — operates Main HQ floor only",
                            "NO — cannot see Main HQ or other branches"
                        ],
                        [
                            "Compare All Branches & Consolidated Profit",
                            "YES — sees Main HQ + all branches side-by-side with company P&L",
                            "NO (unless Owner explicitly grants View Profits for HQ)",
                            "NO — sees only their assigned branch"
                        ],
                        [
                            "Delete Records / Anti-Theft Protection",
                            "YES — full control + views immutable Silent Action History Log",
                            "Controlled by Owner (HQ Lock blocks deletions & price drops)",
                            "Controlled by Owner (HQ Lock blocks deletions & price drops)"
                        ],
                        [
                            "Manage Branches, Permissions & Salary Simulator",
                            "YES — creates branches, edits/deactivates managers, runs Salary Simulator & Scorecard",
                            "NO — cannot remove Owner or alter branch settings",
                            "NO — cannot alter branch settings or permissions"
                        ],
                        [
                            "Brand Logo PDF & Excel Report Exports",
                            "YES — exports official ExBOS-logo-stamped PDF 1.4 & Excel reports for any or all branches",
                            "Exports permitted Main HQ operational reports only",
                            "Exports permitted branch operational reports only"
                        ]
                    ]
                },
                "images": [
                    {
                        "file": "19_owner_vs_hq_manager_hierarchy_desktop.png",
                        "mode": "desktop",
                        "caption": "Figure 5.10 (Desktop Architecture Diagram) — 3-Level Command Hierarchy: How the Business Owner Sits Above Main HQ, the HQ Manager & All Regional Branch Managers"
                    },
                    {
                        "file": "20_mobile_branch_cards_and_inspector.png",
                        "mode": "mobile",
                        "caption": "Figure 5.11 (Mobile Responsive View) — Zero-Scroll Mobile Branch Management Cards, HQ Manager Assignment & Compare All Branches Inspector"
                    },
                ],
            },
        ],
    },
]


def build_markdown() -> str:
    lines = [
        "# EXCELLENCE Business Operating System (ExBOS) — Complete User Handbook",
        "",
        "![ExBOS Official Handbook Cover Page & Brand Logo](handbook_screenshots/00_exbos_handbook_cover_banner.png)",
        "*Official Executive User Handbook & Multi-Branch Operating Manual — Excellence Business Operating System (ExBOS)*",
        "",
        f"**Edition:** {datetime.now(timezone.utc).strftime('%B %Y')}  ",
        "**Prepared By:** Pylarix Corporation · Excellence Business Operating System (ExBOS)  ",
        "**Platform:** ExBOS Web, Mobile PWA & 2-Way WhatsApp Business Operating System  ",
        "**Languages Supported:** English & Ikinyarwanda  ",
        "**Audience:** Business Owners, General Managers, Main HQ Managers, Regional Branch Managers, Accountants & Cashier Teams  ",
        "",
        "---",
        "",
    ]
    for sec in HANDBOOK_SECTIONS:
        lines.append(f"## {sec['part']}")
        lines.append("")
        lines.append(sec["intro"])
        lines.append("")
        for blk in sec["blocks"]:
            lines.append(f"### {blk['heading']}")
            lines.append("")
            for p in blk.get("paragraphs", []):
                lines.append(p)
                lines.append("")
            tbl = blk.get("table")
            if tbl:
                headers = tbl["headers"]
                lines.append("| " + " | ".join(headers) + " |")
                lines.append("| " + " | ".join(["---"] * len(headers)) + " |")
                for row in tbl["rows"]:
                    lines.append("| " + " | ".join(r.replace("\n", " ") for r in row) + " |")
                lines.append("")
            for img in blk.get("images", []):
                lines.append(f"![{img['caption']}](handbook_screenshots/{img['file']})")
                lines.append(f"*{img['caption']}*")
                lines.append("")
        lines.append("---")
        lines.append("")
    return "\n".join(lines)


def build_odt(output_path: Path):
    mimetype = "application/vnd.oasis.opendocument.text"

    embedded_images: list[tuple[str, Path]] = []
    seen_files: set[str] = set()
    for cover_fname in ("00_exbos_cover_logo_seal.png", "00_exbos_handbook_cover_banner.png"):
        cfpath = SHOTS_DIR / cover_fname
        if cfpath.exists() and cover_fname not in seen_files:
            seen_files.add(cover_fname)
            embedded_images.append((cover_fname, cfpath))

    for sec in HANDBOOK_SECTIONS:
        for blk in sec["blocks"]:
            for img in blk.get("images", []):
                fname = img["file"]
                fpath = SHOTS_DIR / fname
                if fpath.exists() and fname not in seen_files:
                    seen_files.add(fname)
                    embedded_images.append((fname, fpath))

    manifest_img_entries = "\n".join(
        f'  <manifest:file-entry manifest:full-path="Pictures/{fname}" manifest:media-type="image/png"/>'
        for fname, _ in embedded_images
    )

    manifest_xml = f"""<?xml version="1.0" encoding="UTF-8"?>
<manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.2">
  <manifest:file-entry manifest:full-path="/" manifest:version="1.2" manifest:media-type="application/vnd.oasis.opendocument.text"/>
  <manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/>
  <manifest:file-entry manifest:full-path="styles.xml" manifest:media-type="text/xml"/>
  <manifest:file-entry manifest:full-path="meta.xml" manifest:media-type="text/xml"/>
{manifest_img_entries}
</manifest:manifest>
"""

    meta_xml = f"""<?xml version="1.0" encoding="UTF-8"?>
<office:document-meta xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0"
  xmlns:dc="http://purl.org/dc/elements/1.1/"
  xmlns:meta="urn:oasis:names:tc:opendocument:xmlns:meta:1.0" office:version="1.2">
  <office:meta>
    <dc:title>EXCELLENCE Business Operating System (ExBOS) — Complete User Handbook</dc:title>
    <dc:description>Complete Business Problem-to-Solution Guide and Dashboard Module Handbook for ExBOS</dc:description>
    <dc:creator>EXCELLENCE Business Operating System</dc:creator>
    <meta:creation-date>{datetime.now(timezone.utc).isoformat()}</meta:creation-date>
  </office:meta>
</office:document-meta>
"""

    styles_xml = """<?xml version="1.0" encoding="UTF-8"?>
<office:document-styles xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0"
  xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0"
  xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"
  xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0"
  xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" office:version="1.2">
  <office:styles>
    <style:default-style style:family="paragraph">
      <style:paragraph-properties fo:line-height="135%"/>
      <style:text-properties style:font-name="Liberation Sans" fo:font-size="10.5pt" fo:color="#1E293B"/>
    </style:default-style>
  </office:styles>
  <office:automatic-styles>
    <style:page-layout style:name="pm1">
      <style:page-layout-properties fo:page-width="21cm" fo:page-height="29.7cm"
        fo:margin-top="2cm" fo:margin-bottom="2cm" fo:margin-left="2cm" fo:margin-right="2cm"/>
    </style:page-layout>
  </office:automatic-styles>
  <office:master-styles>
    <style:master-page style:name="Standard" style:page-layout-name="pm1"/>
  </office:master-styles>
</office:document-styles>
"""

    body_parts = []
    # Official Executive Cover Page with ExBOS Brand Logo Seal & Full Cover Banner
    if (SHOTS_DIR / "00_exbos_cover_logo_seal.png").exists():
        body_parts.append(
            '<text:p text:style-name="ImagePara">'
            '<draw:frame draw:style-name="ScreenshotFrame" draw:name="ExbosCoverLogoSeal" '
            'text:anchor-type="as-char" svg:width="3.6cm" svg:height="3.6cm">'
            '<draw:image xlink:href="Pictures/00_exbos_cover_logo_seal.png" xlink:type="simple" '
            'xlink:show="embed" xlink:actuate="onLoad"/>'
            '</draw:frame>'
            '</text:p>'
        )
    body_parts.append(
        '<text:p text:style-name="DocTitle">'
        "EXCELLENCE BUSINESS OPERATING SYSTEM (ExBOS)"
        "</text:p>"
    )
    body_parts.append(
        '<text:p text:style-name="DocSubtitle">'
        "Official Executive User Handbook: Business Problem-to-Solution Guide, 3-Level Multi-Branch Command Hierarchy, Expense &amp; Salary Affordability Diagnostics &amp; Complete Dashboard Walkthrough"
        "</text:p>"
    )
    body_parts.append(
        '<text:p text:style-name="DocMeta">'
        f"Prepared by Pylarix Corporation · Edition: {datetime.now(timezone.utc).strftime('%B %Y')} · Web, Mobile PWA &amp; 2-Way WhatsApp POS · English &amp; Ikinyarwanda"
        "</text:p>"
    )
    if (SHOTS_DIR / "00_exbos_handbook_cover_banner.png").exists():
        body_parts.append(
            '<text:p text:style-name="ImagePara">'
            '<draw:frame draw:style-name="ScreenshotFrame" draw:name="ExbosHandbookCoverBanner" '
            'text:anchor-type="as-char" svg:width="16.8cm" svg:height="10.32cm">'
            '<draw:image xlink:href="Pictures/00_exbos_handbook_cover_banner.png" xlink:type="simple" '
            'xlink:show="embed" xlink:actuate="onLoad"/>'
            '</draw:frame>'
            '</text:p>'
        )
        body_parts.append(
            '<text:p text:style-name="CaptionPara">'
            "Official ExBOS Enterprise Cover — 6 Specialized Architectures, Multi-Branch Command Hierarchy, Offline-First Engine &amp; RRA Tax Compliance"
            '</text:p>'
        )

    # Cover Metadata & Document Control Table
    body_parts.append('<table:table table:name="ExbosCoverMetaTable" table:style-name="DataTable">')
    body_parts.append('<table:table-column table:style-name="TableCol" table:number-columns-repeated="2"/>')
    cover_meta_rows = [
        ("System & Brand Name", "EXCELLENCE Business Operating System (ExBOS) — Official Brand Seal & Audited Platform"),
        ("Organization / Publisher", "Pylarix Corporation · Enterprise Business Intelligence & SME Operating Systems"),
        ("Supported Platforms", "Desktop Web Browser, Mobile Responsive PWA (Android/iOS), 100% Offline Local Engine, and 2-Way WhatsApp POS Bot"),
        ("Supported Languages", "Full Bilingual Interface: English (EN) and Ikinyarwanda (RW)"),
        ("Intended Audience", "Business Owners (Master Executive Seat), Main HQ Managers, Regional Branch Managers, Accountants, and Sales Cashiers"),
        ("Included Visual Figures", "22 Embedded High-Resolution Desktop & Mobile System Screenshots and Architecture Diagrams"),
    ]
    for k_label, v_val in cover_meta_rows:
        body_parts.append('<table:table-row>')
        body_parts.append(
            '<table:table-cell table:style-name="HeaderCell" office:value-type="string">'
            f'<text:p text:style-name="TableHeaderText">{escape(k_label)}</text:p>'
            '</table:table-cell>'
        )
        body_parts.append(
            '<table:table-cell table:style-name="DataCell" office:value-type="string">'
            f'<text:p text:style-name="TableCellText">{escape(v_val)}</text:p>'
            '</table:table-cell>'
        )
        body_parts.append('</table:table-row>')
    body_parts.append('</table:table>')
    body_parts.append('<text:p text:style-name="BodyPara"/>')

    tbl_counter = 0
    for sec in HANDBOOK_SECTIONS:
        body_parts.append(f'<text:h text:style-name="PartHeading" text:outline-level="1">{escape(sec["part"])}</text:h>')
        body_parts.append(f'<text:p text:style-name="PartIntro">{escape(sec["intro"])}</text:p>')

        for blk in sec["blocks"]:
            body_parts.append(
                f'<text:h text:style-name="SectionHeading" text:outline-level="2">{escape(blk["heading"])}</text:h>'
            )
            for p in blk.get("paragraphs", []):
                style_name = "BulletPara" if p.startswith(("•", "1.", "2.", "3.", "4.", "5.", "6.", "  -")) else "BodyPara"
                body_parts.append(f'<text:p text:style-name="{style_name}">{escape(p)}</text:p>')

            tbl = blk.get("table")
            if tbl:
                tbl_counter += 1
                headers = tbl["headers"]
                t_name = f"ExbosTable{tbl_counter}"
                body_parts.append(f'<table:table table:name="{t_name}" table:style-name="DataTable">')
                body_parts.append(
                    f'<table:table-column table:style-name="TableCol" table:number-columns-repeated="{len(headers)}"/>'
                )
                # Header Row
                body_parts.append('<table:table-row>')
                for h_text in headers:
                    body_parts.append(
                        '<table:table-cell table:style-name="HeaderCell" office:value-type="string">'
                        f'<text:p text:style-name="TableHeaderText">{escape(h_text)}</text:p>'
                        "</table:table-cell>"
                    )
                body_parts.append("</table:table-row>")
                # Data Rows
                for row in tbl["rows"]:
                    body_parts.append('<table:table-row>')
                    for c_idx, cell_text in enumerate(row):
                        p_style = "TableCellBold" if c_idx == 0 else "TableCellText"
                        body_parts.append(
                            '<table:table-cell table:style-name="DataCell" office:value-type="string">'
                            f'<text:p text:style-name="{p_style}">{escape(cell_text)}</text:p>'
                            "</table:table-cell>"
                        )
                    body_parts.append("</table:table-row>")
                body_parts.append("</table:table>")
                body_parts.append('<text:p text:style-name="BodyPara"/>')

            for img_idx, img in enumerate(blk.get("images", []), start=1):
                fname = img["file"]
                fpath = SHOTS_DIR / fname
                if not fpath.exists():
                    continue
                px_w, px_h = get_png_dimensions(fpath)
                is_mobile = img.get("mode") == "mobile" or px_w <= 600
                width_cm = 7.4 if is_mobile else 16.2
                height_cm = round(width_cm * (px_h / max(1.0, float(px_w))), 2)
                if height_cm > 18.5:
                    scale = 18.5 / height_cm
                    height_cm = 18.5
                    width_cm = round(width_cm * scale, 2)
                frame_name = f"Screenshot_{fname}_{img_idx}"
                body_parts.append(
                    '<text:p text:style-name="ImagePara">'
                    f'<draw:frame draw:style-name="ScreenshotFrame" draw:name="{escape(frame_name)}" '
                    f'text:anchor-type="as-char" svg:width="{width_cm}cm" svg:height="{height_cm}cm">'
                    f'<draw:image xlink:href="Pictures/{escape(fname)}" xlink:type="simple" '
                    'xlink:show="embed" xlink:actuate="onLoad"/>'
                    "</draw:frame>"
                    "</text:p>"
                )
                body_parts.append(
                    f'<text:p text:style-name="CaptionPara">{escape(img["caption"])}</text:p>'
                )

    content_xml = f"""<?xml version="1.0" encoding="UTF-8"?>
<office:document-content
  xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0"
  xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0"
  xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"
  xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0"
  xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0"
  xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0"
  xmlns:xlink="http://www.w3.org/1999/xlink"
  xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0"
  office:version="1.2">
  <office:automatic-styles>
    <style:style style:name="DocTitle" style:family="paragraph">
      <style:paragraph-properties fo:margin-top="0.2cm" fo:margin-bottom="0.2cm" fo:background-color="#06143D" fo:padding="0.45cm"/>
      <style:text-properties fo:font-size="18pt" fo:font-weight="bold" fo:color="#FFFFFF"/>
    </style:style>
    <style:style style:name="DocSubtitle" style:family="paragraph">
      <style:paragraph-properties fo:margin-top="0.15cm" fo:margin-bottom="0.15cm"/>
      <style:text-properties fo:font-size="12.5pt" fo:font-weight="bold" fo:color="#0A2786"/>
    </style:style>
    <style:style style:name="DocMeta" style:family="paragraph">
      <style:paragraph-properties fo:margin-bottom="0.6cm" fo:border-bottom="1.5pt solid #218DFF" fo:padding-bottom="0.25cm"/>
      <style:text-properties fo:font-size="9.5pt" fo:color="#475569"/>
    </style:style>
    <style:style style:name="PartHeading" style:family="paragraph">
      <style:paragraph-properties fo:margin-top="0.7cm" fo:margin-bottom="0.25cm" fo:background-color="#0A2786" fo:padding="0.3cm" fo:keep-with-next="always"/>
      <style:text-properties fo:font-size="13.5pt" fo:font-weight="bold" fo:color="#FFFFFF"/>
    </style:style>
    <style:style style:name="PartIntro" style:family="paragraph">
      <style:paragraph-properties fo:margin-top="0.15cm" fo:margin-bottom="0.35cm" fo:background-color="#EEF6FF" fo:padding="0.3cm" fo:border-left="3pt solid #218DFF"/>
      <style:text-properties fo:font-size="10.5pt" fo:font-style="italic" fo:color="#0F172A"/>
    </style:style>
    <style:style style:name="SectionHeading" style:family="paragraph">
      <style:paragraph-properties fo:margin-top="0.5cm" fo:margin-bottom="0.2cm" fo:border-bottom="1pt solid #CBD5E1" fo:padding-bottom="0.1cm" fo:keep-with-next="always"/>
      <style:text-properties fo:font-size="12pt" fo:font-weight="bold" fo:color="#0A2786"/>
    </style:style>
    <style:style style:name="BodyPara" style:family="paragraph">
      <style:paragraph-properties fo:margin-top="0.1cm" fo:margin-bottom="0.2cm" fo:line-height="135%"/>
      <style:text-properties fo:font-size="10.5pt" fo:color="#1E293B"/>
    </style:style>
    <style:style style:name="BulletPara" style:family="paragraph">
      <style:paragraph-properties fo:margin-top="0.08cm" fo:margin-bottom="0.14cm" fo:margin-left="0.45cm" fo:line-height="135%"/>
      <style:text-properties fo:font-size="10.2pt" fo:color="#0F172A"/>
    </style:style>
    <style:style style:name="DataTable" style:family="table">
      <style:table-properties style:width="17cm" fo:margin-top="0.25cm" fo:margin-bottom="0.35cm" table:align="margins"/>
    </style:style>
    <style:style style:name="TableCol" style:family="table-column">
      <style:table-column-properties style:use-optimal-column-width="true"/>
    </style:style>
    <style:style style:name="HeaderCell" style:family="table-cell">
      <style:table-cell-properties fo:background-color="#06143D" fo:padding="0.22cm" fo:border="0.5pt solid #94A3B8"/>
    </style:style>
    <style:style style:name="DataCell" style:family="table-cell">
      <style:table-cell-properties fo:background-color="#FFFFFF" fo:padding="0.2cm" fo:border="0.5pt solid #CBD5E1"/>
    </style:style>
    <style:style style:name="TableHeaderText" style:family="paragraph">
      <style:text-properties fo:font-size="9.5pt" fo:font-weight="bold" fo:color="#FFFFFF"/>
    </style:style>
    <style:style style:name="TableCellBold" style:family="paragraph">
      <style:text-properties fo:font-size="9.5pt" fo:font-weight="bold" fo:color="#0A2786"/>
    </style:style>
    <style:style style:name="TableCellText" style:family="paragraph">
      <style:text-properties fo:font-size="9.5pt" fo:color="#1E293B"/>
    </style:style>
    <style:style style:name="ImagePara" style:family="paragraph">
      <style:paragraph-properties fo:margin-top="0.35cm" fo:margin-bottom="0.1cm" fo:text-align="center" fo:keep-with-next="always"/>
    </style:style>
    <style:style style:name="CaptionPara" style:family="paragraph">
      <style:paragraph-properties fo:margin-top="0.05cm" fo:margin-bottom="0.4cm" fo:text-align="center"/>
      <style:text-properties fo:font-size="9pt" fo:font-style="italic" fo:font-weight="bold" fo:color="#0A2786"/>
    </style:style>
    <style:style style:name="ScreenshotFrame" style:family="graphic">
      <style:graphic-properties fo:border="1pt solid #218DFF" fo:padding="0.08cm" fo:background-color="#03091F" style:vertical-pos="top" style:vertical-rel="baseline"/>
    </style:style>
  </office:automatic-styles>
  <office:body>
    <office:text>
      {"".join(body_parts)}
    </office:text>
  </office:body>
</office:document-content>
"""

    output_path.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(output_path, "w") as zf:
        # Per ODF 1.2 specification, 'mimetype' MUST be first entry and uncompressed (ZIP_STORED)
        zf.writestr("mimetype", mimetype, compress_type=zipfile.ZIP_STORED)
        zf.writestr("META-INF/manifest.xml", manifest_xml, compress_type=zipfile.ZIP_DEFLATED)
        zf.writestr("meta.xml", meta_xml, compress_type=zipfile.ZIP_DEFLATED)
        zf.writestr("styles.xml", styles_xml, compress_type=zipfile.ZIP_DEFLATED)
        zf.writestr("content.xml", content_xml, compress_type=zipfile.ZIP_DEFLATED)
        for fname, fpath in embedded_images:
            zf.write(fpath, arcname=f"Pictures/{fname}", compress_type=zipfile.ZIP_STORED)


if __name__ == "__main__":
    build_odt(ODT_PATH)
    MD_PATH.write_text(build_markdown(), encoding="utf-8")
    print(f"Generated ODT: {ODT_PATH} ({ODT_PATH.stat().st_size:,} bytes)")
    print(f"Generated MD:  {MD_PATH} ({MD_PATH.stat().st_size:,} bytes)")

