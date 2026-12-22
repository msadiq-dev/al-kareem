import type { Lang } from '../types/store';

export const COPY: Record<
  Lang,
  {
    nav: {
      shop: string;
      calculator: string;
      myKist: string;
      admin: string;
      contact: string;
      applyNow: string;
    };
    hero: {
      eyebrow: string;
      title: string;
      subtitle: string;
      ctaPrimary: string;
      ctaSecondary: string;
      howItWorksTitle: string;
      steps: { title: string; desc: string }[];
    };
    shop: {
      featuredTitle: string;
      featuredSubtitle: string;
      searchPlaceholder: string;
      smartSearchBtn: string;
      advisorBtn: string;
      allCategories: string;
      cashPrice: string;
      fromMonth: string;
      cashOnly: string;
      viewPlan: string;
      inStock: string;
      outOfStock: string;
    };
    calc: {
      title: string;
      advanceLabel: string;
      durationLabel: string;
      financed: string;
      markup: string;
      totalPayable: string;
      monthlyKist: string;
      lastKist: string;
      grandTotal: string;
      applyBtn: string;
      cashOrderBtn: string;
      fixedNote: string;
    };
  }
> = {
  en: {
    nav: {
      shop: 'Shop',
      calculator: 'Calculator',
      myKist: 'My Kist',
      admin: 'Admin',
      contact: 'Support',
      applyNow: 'Apply Now',
    },
    hero: {
      eyebrow: 'Peshawar Trusted Showroom · Cash & Easy Monthly Kist',
      title: 'Electronics, Bikes & Appliances on Transparent Monthly Installments',
      subtitle:
        'Compare exact cash and kist plans upfront, upload documents from home, and pay monthly kists via JazzCash, Easypaisa, or Bank IBFT with verified digital receipts.',
      ctaPrimary: 'Browse Installment Plans',
      ctaSecondary: 'Help Me Choose',
      howItWorksTitle: 'How Kist Works at AL-Kareem',
      steps: [
        { title: '01. Choose Plan', desc: 'Pick 3 to 24 months and adjust your advance live.' },
        { title: '02. Apply Online', desc: 'Submit CNIC and 2 guarantors from home.' },
        { title: '03. Verify & Deliver', desc: 'Owner confirms terms and hands over your item with warranty.' },
        { title: '04. Pay Kist & Track', desc: 'Upload JazzCash/Easypaisa proof and download digital receipts.' },
      ],
    },
    shop: {
      featuredTitle: 'Featured Appliances & Bikes',
      featuredSubtitle: 'Transparent rupee pricing with live installment schedules on eligible products.',
      searchPlaceholder: 'Try: "garmi ke liye sasta cooler" or "Honda 70"',
      smartSearchBtn: 'Smart Search',
      advisorBtn: 'Help Me Choose',
      allCategories: 'All Items',
      cashPrice: 'Cash Price',
      fromMonth: 'From',
      cashOnly: 'Cash Only',
      viewPlan: 'View Plan & Apply',
      inStock: 'In Stock',
      outOfStock: 'Out of Stock',
    },
    calc: {
      title: 'Live Kist Calculator',
      advanceLabel: 'Down Payment (Advance)',
      durationLabel: 'Installment Duration',
      financed: 'Financed Amount',
      markup: 'Fixed Plan Markup',
      totalPayable: 'Total Payable on Kist',
      monthlyKist: 'Monthly Kist',
      lastKist: 'Final Month Kist',
      grandTotal: 'Grand Total (Adv + Kists)',
      applyBtn: 'Apply for Installment',
      cashOrderBtn: 'Order on Cash (COD)',
      fixedNote: 'Fixed installment price agreed upfront. Final approval after document verification at shop.',
    },
  },
  ur: {
    nav: {
      shop: 'دکان',
      calculator: 'کیلکولیٹر',
      myKist: 'میری قسط',
      admin: 'ایڈمن',
      contact: 'رابطہ',
      applyNow: 'درخواست دیں',
    },
    hero: {
      eyebrow: 'پشاور کا قابلِ اعتماد شوروم · نقد اور آسان ماہانہ اقساط',
      title: 'الیکٹرانکس، موٹر سائیکلز اور گھریلو آلات آسان ماہانہ اقساط پر',
      subtitle:
        'فوری قسط کیلکولیٹر سے ماہانہ قسط چیک کریں، گھر بیٹھے کاغذات جمع کروائیں، اور جاز کیش، ایزی پیسہ یا بینک کے ذریعے قسط ادا کر کے ڈیجیٹل رسید حاصل کریں۔',
      ctaPrimary: 'اقساط کے پلان دیکھیں',
      ctaSecondary: 'بہترین چیز منتخب کریں',
      howItWorksTitle: 'AL-Kareem پر قسط لینے کا آسان طریقہ',
      steps: [
        { title: '01. پلان منتخب کریں', desc: '3 سے 24 ماہ تک اپنی مرضی کا ایڈوانس اور قسط طے کریں۔' },
        { title: '02. آن لائن درخواست', desc: 'شناختی کارڈ اور دو ضمانتیوں کی تفصیل گھر بیٹھے جمع کروائیں۔' },
        { title: '03. تصدیق اور ڈیلیوری', desc: 'منظوری کے بعد وارنٹی کے ساتھ سامان حوالے کیا جائے گا۔' },
        { title: '04. قسط ادائیگی و رسید', desc: 'اسکرین شاٹ اپ لوڈ کریں اور فوری ڈیجیٹل رسید حاصل کریں۔' },
      ],
    },
    shop: {
      featuredTitle: 'نمایاں الیکٹرانکس اور موٹر سائیکلز',
      featuredSubtitle: 'صاف اور شفاف قیمتیں، نقد اور ماہانہ اقساط دونوں سہولیات کے ساتھ۔',
      searchPlaceholder: 'لکھیں: "گرمی کے لیے سستا کولر" یا "Honda 70"',
      smartSearchBtn: 'سمارٹ سرچ',
      advisorBtn: 'انتخاب میں مدد',
      allCategories: 'تمام اشیاء',
      cashPrice: 'نقد قیمت',
      fromMonth: 'ماہانہ قسط',
      cashOnly: 'صرف نقد',
      viewPlan: 'تفصیل اور قسط پلان',
      inStock: 'دستیاب ہے',
      outOfStock: 'اسٹاک ختم',
    },
    calc: {
      title: 'لائیو قسط کیلکولیٹر',
      advanceLabel: 'ایڈوانس رقم',
      durationLabel: 'اقساط کی مدت',
      financed: 'بقایا رقم',
      markup: 'مقررہ منافع',
      totalPayable: 'کل قابلِ ادائیگی اقساط',
      monthlyKist: 'ماہانہ قسط',
      lastKist: 'آخری ماہ کی قسط',
      grandTotal: 'مجموعی قیمت (ایڈوانس سمیت)',
      applyBtn: 'قسط کے لیے درخواست دیں',
      cashOrderBtn: 'نقد آرڈر کریں (COD)',
      fixedNote: 'مقررہ قسط کی رقم پہلے سے طے ہوتی ہے۔ حتمی منظوری کاغذات کی تصدیق کے بعد ہو گی۔',
    },
  },
};
