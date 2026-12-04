/* Campaign Management Software by Digi Bhai — Firebase কনফিগ (উদাহরণ)
   ================================================================
   এই ফাইলটি কপি করে নাম দিন:  src/firebase-config.js
   তারপর নিচের মানগুলো আপনার নিজের Firebase প্রজেক্টের মান দিয়ে বদলান।
   আসল কী কখনো গিট/শেয়ার করা ফাইলে দেবেন না — firebase-config.js
   .gitignore-এ আছে, শুধু এই .example ফাইলটি রিপোতে থাকে।

   মানগুলো পাবেন: Firebase Console → Project settings → Your apps → Web app
   সেটআপের ধাপ: SYNC-SETUP.md দেখুন (প্রায় ১৫ মিনিট, ফ্রি)। */
window.__FIREBASE_CONFIG__ = {
  apiKey: 'YOUR_API_KEY',
  authDomain: 'YOUR_PROJECT.firebaseapp.com',
  projectId: 'YOUR_PROJECT_ID',
  storageBucket: 'YOUR_PROJECT.appspot.com',
  messagingSenderId: 'YOUR_SENDER_ID',
  appId: 'YOUR_APP_ID'
};
