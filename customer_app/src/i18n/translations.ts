export type AppLanguage = 'en' | 'hi';

const en = {
  common: {
    language: 'Language',
    all: 'All',
    unread: 'Unread',
    markAllRead: 'Mark all read',
    cancel: 'Cancel',
    save: 'Save',
  },
  tabs: {
    home: 'Home',
    catalog: 'Catalog',
    orders: 'Orders',
    account: 'Account',
  },
  home: {
    wholesaleStorefront: 'Wholesale Storefront',
    goodMorning: 'Good morning, {name}',
    goodAfternoon: 'Good afternoon, {name}',
    goodEvening: 'Good evening, {name}',
    switchHub: 'Switch',
    browseCategories: 'Browse categories',
    seeAll: 'See all',
  },
  notifications: {
    title: 'Notifications',
    allCaughtUp: "You're all caught up!",
    noUnread: 'No unread notifications right now.',
  },
  status: {
    pending: 'Pending',
    delivered: 'Delivered',
    open: 'Open',
    inReview: 'In Review',
    resolved: 'Resolved',
    escalated: 'Escalated',
  },
};

export type TranslationDict = typeof en;

const hi: TranslationDict = {
  common: {
    language: 'भाषा',
    all: 'सभी',
    unread: 'अपठित',
    markAllRead: 'सभी पढ़ा चिह्नित करें',
    cancel: 'रद्द करें',
    save: 'सहेजें',
  },
  tabs: {
    home: 'होम',
    catalog: 'कैटलॉग',
    orders: 'ऑर्डर',
    account: 'खाता',
  },
  home: {
    wholesaleStorefront: 'थोक स्टोरफ्रंट',
    goodMorning: 'सुप्रभात, {name}',
    goodAfternoon: 'नमस्कार, {name}',
    goodEvening: 'शुभ संध्या, {name}',
    switchHub: 'बदलें',
    browseCategories: 'श्रेणियाँ देखें',
    seeAll: 'सभी देखें',
  },
  notifications: {
    title: 'सूचनाएँ',
    allCaughtUp: 'आप पूरी तरह अपडेट हैं!',
    noUnread: 'अभी कोई अपठित सूचना नहीं है।',
  },
  status: {
    pending: 'लंबित',
    delivered: 'डिलीवर हुआ',
    open: 'खुला',
    inReview: 'समीक्षा में',
    resolved: 'हल हुआ',
    escalated: 'एस्केलेट किया गया',
  },
};

export const TRANSLATIONS: Record<AppLanguage, TranslationDict> = { en, hi };
