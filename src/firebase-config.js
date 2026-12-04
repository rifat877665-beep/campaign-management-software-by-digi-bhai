/* Campaign Management Software by Digi Bhai — Firebase কনফিগ (শেয়ার করা প্রজেক্ট)
   ============================================================================
   v2.1.1 থেকে এই ফাইলটি অ্যাপের সঙ্গেই আসে — সাধারণ ব্যবহারকারীর আর কোনো
   Firebase সেটআপ লাগে না; শুধু অ্যাপে রেজিস্টার করলেই সিঙ্ক চালু হয়।
   প্রজেক্ট: digi-bhai-campaign (Digi Bhai-এর শেয়ার করা Firebase প্রজেক্ট)।

   🔑 apiKey নিয়ে ভয় পাবেন না: Firebase-এর apiKey ইচ্ছে করেই প্রকাশ্য
   (public) — এটি কোনো গোপন পাসওয়ার্ড নয়। আসল সুরক্ষা থাকে লগইন (Auth) +
   Firestore Rules-এ: apiKey জানলেও কেউ অন্যের ডেটা পড়তে পারবে না, কারণ
   Rules শুধু লগইন করা মালিককেই (নিজের uid) পড়তে/লিখতে দেয়।
   ডেভেলপার নিজের প্রজেক্ট ব্যবহার করতে চাইলে firebase-config.example.js
   দেখুন ও SYNC-SETUP.md পড়ুন। */
window.__FIREBASE_CONFIG__ = {
  apiKey: 'AIzaSyCvnj1oLVqqFXx-2Hko7JPFqDR5mYqgPPY',
  authDomain: 'digi-bhai-campaign.firebaseapp.com',
  projectId: 'digi-bhai-campaign',
  storageBucket: 'digi-bhai-campaign.firebasestorage.app',
  messagingSenderId: '740436569688',
  appId: '1:740436569688:web:2140dd00d3274522a1642d'
};
