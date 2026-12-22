import { env, validateServerStartupEnv } from '../src/lib/env.js';
import { closeMongo, collections, requireDb } from '../src/lib/db.js';
import { SEED_CATEGORIES } from '../src/lib/seedData.js';
import type { Product } from '../src/types/store.js';

const SAMPLE_PRODUCTS: Product[] = [
  {
    id: 'prod-honda-cd70',
    name: 'Honda CD 70 (2026 Model)',
    slug: 'honda-cd-70-2026',
    brand: 'Honda',
    categorySlug: 'bikes',
    categoryName: 'Bikes',
    shortDescription: '70cc commuter bike with 4-stroke OHC engine and genuine parts warranty.',
    description:
      'Brand new Honda CD 70 (2026 Euro-II) in classic Red and Black. Ideal for daily office commute and family use with 55+ km/litre fuel average and transparent registration file handling.',
    descriptionUrdu: 'ہنڈا سی ڈی 70 (2026 ماڈل) بہترین فیول ایوریج اور مضبوط انجن کے ساتھ آسان ماہانہ اقساط پر دستیاب ہے۔',
    specs: [
      { key: 'Engine', value: '72cc 4-Stroke Air Cooled' },
      { key: 'Model Year', value: '2026 Euro-II' },
      { key: 'Colours', value: 'Red / Black' },
      { key: 'Registration', value: 'Biometric & smart card file handed over on clearance' },
    ],
    imageUrl: '/assets/images/product_70cc_motorcycle_1796898325032.jpg',
    illustrationKey: 'bike',
    imageAlt: 'Honda CD 70 red 2026 commuter motorcycle in studio lighting',
    cashPrice: 159900,
    stock: 7,
    warranty: '3 Years Engine Warranty + 2 Free Service Coupons',
    installmentAvailable: true,
    minAdvancePercent: 20,
    isFeatured: true,
    isActive: true,
    seoTitle: 'Honda CD 70 2026 on Easy Installments — AL-Sadie',
    seoDescription: 'Buy Honda CD 70 on cash or monthly kist starting with 20% advance.',
    tags: ['bike', 'honda', '70cc', 'commuter', 'cd70'],
  },
  {
    id: 'prod-dawlance-freezer',
    name: 'Dawlance Inverter Double-Door Freezer DF-400',
    slug: 'dawlance-inverter-freezer-df400',
    brand: 'Dawlance',
    categorySlug: 'freezers',
    categoryName: 'Freezers & Fridges',
    shortDescription: '14 Cu. Ft. low-voltage inverter deep freezer with 55% electricity saving and rapid freeze.',
    description:
      'Designed for Pakistani summers and voltage fluctuations (135V–260V). Features copper condenser coils, twin-door separate chiller compartment, and 12-year compressor warranty.',
    descriptionUrdu: 'ڈاولینس انورٹر ڈبل ڈور فریزر کم بجلی خرچ اور 12 سالہ کمپریسر وارنٹی کے ساتھ۔',
    specs: [
      { key: 'Capacity', value: '14 Cu. Ft. (395 Litres)' },
      { key: 'Inverter', value: 'Yes — Up to 55% Power Saving' },
      { key: 'Voltage Range', value: '135V – 260V Stabilizer Free' },
      { key: 'Compressor', value: 'R600a Eco Copper Coil' },
    ],
    imageUrl: '/assets/images/product_inverter_freezer_1796898324836.jpg',
    illustrationKey: 'freezer',
    imageAlt: 'Dawlance brushed silver double-door inverter freezer unit',
    cashPrice: 100000,
    stock: 11,
    warranty: '12 Years Compressor + 1 Year Parts Official Warranty',
    installmentAvailable: true,
    minAdvancePercent: 20,
    customPlans: [
      { months: 3, markupPercent: 6, isActive: true },
      { months: 6, markupPercent: 10, isActive: true },
      { months: 12, markupPercent: 15, isActive: true },
      { months: 18, markupPercent: 24, isActive: true },
    ],
    isFeatured: true,
    isActive: true,
    seoTitle: 'Dawlance Inverter Deep Freezer on Kist — AL-Sadie',
    seoDescription: 'Dawlance DF-400 inverter freezer cash price Rs. 100,000 and 12-month kist plans.',
    tags: ['freezer', 'fridge', 'dawlance', 'inverter'],
  },
  {
    id: 'prod-gree-ac',
    name: 'Gree 1.5 Ton Fairy DC Inverter Split AC',
    slug: 'gree-1-5-ton-fairy-inverter-ac',
    brand: 'Gree',
    categorySlug: 'air-conditioners',
    categoryName: 'Air Conditioners',
    shortDescription: 'Heat & Cool T3 tropical compressor split AC built to cool steadily at 52°C ambient heat.',
    description:
      'Gree Fairy 1.5 Ton Full DC Inverter with 4-way air swing, generator-mode wattage lock, and self-cleaning evaporator. Standard indoor/outdoor mounting bracket included.',
    descriptionUrdu: 'گری 1.5 ٹن ڈی سی انورٹر اے سی ہیٹ اینڈ کول فیچر کے ساتھ گرمیوں میں شاندار کولنگ۔',
    specs: [
      { key: 'Tonnage', value: '1.5 Ton (18,000 BTU)' },
      { key: 'Inverter', value: 'Full DC Heat & Cool (T3)' },
      { key: 'Installation', value: 'Standard 10ft Copper Kit Included' },
      { key: 'Warranty', value: '10 Years Compressor / 4 Years PCB' },
    ],
    imageUrl: '/assets/images/product_inverter_ac_1796898325324.jpg',
    illustrationKey: 'ac',
    imageAlt: 'Gree 1.5 Ton matte white DC inverter split AC wall unit',
    cashPrice: 168000,
    stock: 6,
    warranty: '10 Years Compressor + 4 Years PCB Official Warranty',
    installmentAvailable: true,
    minAdvancePercent: 25,
    isFeatured: true,
    isActive: true,
    seoTitle: 'Gree 1.5 Ton DC Inverter AC on Installments — AL-Sadie',
    seoDescription: 'Buy Gree Fairy 1.5 Ton Inverter AC in Peshawar on easy monthly kist.',
    tags: ['ac', 'gree', 'inverter', 'cooling', 'summer'],
  },
  {
    id: 'prod-zaxmco-z9',
    name: 'Zaxmco Z9 Pro (8GB / 256GB PTA Approved)',
    slug: 'zaxmco-z9-pro-8-256',
    brand: 'Zaxmco',
    categorySlug: 'mobile-phones',
    categoryName: 'Mobile Phones',
    shortDescription: 'Official PTA-approved 6.7" AMOLED smartphone with 5000mAh battery and 33W fast charger in box.',
    description:
      'Zaxmco Z9 Pro offers smooth 120Hz AMOLED visuals, 8GB RAM + 256GB UFS storage, dual SIM official PTA approval, and a 50MP AI triple camera.',
    descriptionUrdu: 'زیکسمکو Z9 پرو پی ٹی اے سے منظور شدہ 8 جی بی ریم اور 256 جی بی میموری کے ساتھ آسان اقساط پر۔',
    specs: [
      { key: 'RAM / ROM', value: '8GB RAM / 256GB Storage' },
      { key: 'Battery', value: '5000 mAh · 33W Fast Charge' },
      { key: 'Camera', value: '50MP Main + 16MP Selfie' },
      { key: 'PTA Approved', value: 'Yes — Official Dual SIM' },
    ],
    imageUrl: '/assets/images/product_smartphone_zaxmco_1796898326346.jpg',
    illustrationKey: 'phone',
    imageAlt: 'Zaxmco Z9 Pro emerald smartphone on travertine pedestal',
    cashPrice: 48500,
    stock: 19,
    warranty: '1 Year Official Brand & PTA Warranty',
    installmentAvailable: true,
    minAdvancePercent: 20,
    isFeatured: true,
    isActive: true,
    seoTitle: 'Zaxmco Z9 Pro PTA Approved Mobile on Kist — AL-Sadie',
    seoDescription: 'Zaxmco Z9 Pro 8/256 smartphone cash & 3–12 month installments.',
    tags: ['mobile', 'zaxmco', 'phone', 'pta', 'smartphone'],
  },
  {
    id: 'prod-united-70',
    name: 'United US 70 Classic (2026 Model)',
    slug: 'united-us-70-2026',
    brand: 'United',
    categorySlug: 'bikes',
    categoryName: 'Bikes',
    shortDescription: 'Budget-friendly 70cc daily commuter motorcycle with spare-parts compatibility across Pakistan.',
    description:
      'United US 70 Classic delivers economical daily transport with comfortable long seat, reinforced rims, and low maintenance cost.',
    descriptionUrdu: 'یونائیٹڈ 70 سی سی موٹر سائیکل کم ایڈوانس اور سستی ماہانہ قسط کے ساتھ۔',
    specs: [
      { key: 'Engine', value: '70cc 4-Stroke Single Cylinder' },
      { key: 'Model Year', value: '2026' },
      { key: 'Colour', value: 'Classic Red / Black' },
      { key: 'Registration', value: 'Original invoice & excise verification included' },
    ],
    imageUrl: '/assets/images/product_70cc_motorcycle_1796898325032.jpg',
    illustrationKey: 'bike',
    imageAlt: 'United US 70 classic red commuter bike',
    cashPrice: 112000,
    stock: 9,
    warranty: '1 Year Engine Warranty',
    installmentAvailable: true,
    minAdvancePercent: 20,
    isFeatured: true,
    isActive: true,
    seoTitle: 'United 70cc Bike on Easy Kist — AL-Sadie',
    seoDescription: 'Affordable United US 70cc motorcycle on 6 to 24 months installments.',
    tags: ['bike', 'united', '70cc', 'sasta bike'],
  },
  {
    id: 'prod-super-asia-cooler',
    name: 'Super Asia ECM-6500 Plus Room Air Cooler',
    slug: 'super-asia-ecm-6500-air-cooler',
    brand: 'Super Asia',
    categorySlug: 'coolers-fans',
    categoryName: 'Air Coolers & Fans',
    shortDescription: '55-litre high-airflow desert cooler with ice chamber and pure copper motor for summer relief.',
    description:
      'Built for load-shedding resilience (runs smoothly on UPS/solar inverter), featuring 2-inch high-density honeycomb cooling pads and heavy-duty caster wheels.',
    descriptionUrdu: 'سپر ایشیا ایئر کولر کاپر موٹر اور آئس باکس کے ساتھ یو پی ایس پر بھی چلتا ہے۔',
    specs: [
      { key: 'Tank Capacity', value: '55 Litres + Ice Chamber' },
      { key: 'Motor', value: '100% Pure Copper · UPS Compatible' },
      { key: 'Cooling Pads', value: '2-inch Anti-Bacterial Honeycomb' },
      { key: 'Warranty', value: '1 Year Motor Warranty' },
    ],
    illustrationKey: 'cooler',
    imageAlt: 'Super Asia ECM-6500 room air cooler illustration',
    cashPrice: 28500,
    stock: 15,
    warranty: '1 Year Official Motor Warranty',
    installmentAvailable: true,
    minAdvancePercent: 20,
    isFeatured: true,
    isActive: true,
    seoTitle: 'Super Asia Air Cooler on Cash & Kist — AL-Sadie',
    seoDescription: 'Affordable Super Asia ECM-6500 Air Cooler on cash & monthly kist.',
    tags: ['cooler', 'garmi', 'summer', 'super asia', 'sasta'],
  },
  {
    id: 'prod-pakfan-inverter',
    name: 'Pak Fan 56" Energy Saver BLDC Ceiling Fan',
    slug: 'pak-fan-56-bldc-inverter',
    brand: 'Pak Fan',
    categorySlug: 'coolers-fans',
    categoryName: 'Air Coolers & Fans',
    shortDescription: '35-watt remote-controlled BLDC ceiling fan that saves up to 65% on monthly electricity bills.',
    description:
      'Uses pure electrical steel silicon sheets and 99.9% copper winding. Ideal for solar & battery backup homes.',
    descriptionUrdu: 'پاک فین 35 واٹ انرجی سیور پنکھا ریموٹ کنٹرول اور 100 فیصد کاپر وائنڈنگ کے ساتھ۔',
    specs: [
      { key: 'Blade Size', value: '56 Inches (Aluminum)' },
      { key: 'Winding', value: '99.9% Pure Copper BLDC (35W)' },
      { key: 'Control', value: 'RF Remote + Timer Included' },
      { key: 'Warranty', value: '3 Years Motor & PCB Warranty' },
    ],
    illustrationKey: 'fan',
    imageAlt: 'Pak Fan 56 inch BLDC energy saver ceiling fan',
    cashPrice: 12800,
    stock: 28,
    warranty: '3 Years Official Warranty',
    installmentAvailable: false,
    isFeatured: false,
    isActive: true,
    seoTitle: 'Pak Fan 56" 35W BLDC Energy Saver — AL-Sadie',
    seoDescription: 'Cash price Rs. 12,800 — Save 65% electricity with Pak Fan BLDC.',
    tags: ['fan', 'pak fan', 'inverter fan', 'ceiling fan'],
  },
  {
    id: 'prod-haier-washer',
    name: 'Haier 9kg Top-Load Fully Automatic Washing Machine',
    slug: 'haier-9kg-automatic-washer',
    brand: 'Haier',
    categorySlug: 'home-appliances',
    categoryName: 'Home Appliances',
    shortDescription: 'Pillow-drum 9kg automatic washer with zero-pressure water inlet and 10-year motor warranty.',
    description:
      'Handles low water-tank pressure effortlessly. One-touch fuzzy logic wash program, stainless drum, and tempered soft-close glass lid.',
    descriptionUrdu: 'ہائر 9 کلو فلی آٹومیٹک واشنگ مشین کم پانی کے پریشر پر بھی بہترین کارکردگی۔',
    specs: [
      { key: 'Capacity', value: '9.0 kg Wash & Spin' },
      { key: 'Water Pressure', value: 'Near Zero-Pressure Valve' },
      { key: 'Drum', value: 'Stainless Steel Pillow Drum' },
      { key: 'Warranty', value: '10 Years Motor + 1 Year Parts' },
    ],
    illustrationKey: 'washer',
    imageAlt: 'Haier 9kg fully automatic top-load washing machine',
    cashPrice: 74000,
    stock: 8,
    warranty: '10 Years Motor Official Warranty',
    installmentAvailable: true,
    minAdvancePercent: 20,
    isFeatured: false,
    isActive: true,
    seoTitle: 'Haier 9kg Automatic Washing Machine on Kist — AL-Sadie',
    seoDescription: 'Buy Haier 9kg top-load washing machine on easy monthly installments.',
    tags: ['washing machine', 'haier', 'appliance', 'laundry'],
  },
];

async function runSeed() {
  if (!env.mongodbUri) {
    throw new Error('MONGODB_URI is required to run the seed script.');
  }
  validateServerStartupEnv();
  const db = await requireDb();
  const cols = collections(db);

  for (const cat of SEED_CATEGORIES) {
    await cols.categories.updateOne(
      { _id: cat.id },
      { $setOnInsert: { _id: cat.id, ...cat } },
      { upsert: true }
    );
  }

  let insertedProducts = 0;
  for (const prod of SAMPLE_PRODUCTS) {
    const res = await cols.products.updateOne(
      { _id: prod.id },
      { $setOnInsert: { _id: prod.id, ...prod } },
      { upsert: true }
    );
    if (res.upsertedCount > 0) insertedProducts += 1;
  }

  console.log(`Seed complete: ensured ${SEED_CATEGORIES.length} categories and inserted ${insertedProducts} sample products.`);
}

runSeed()
  .catch((err) => {
    console.error('Seed script failed:', err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => closeMongo());
