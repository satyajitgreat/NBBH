import React, { createContext, useContext, useEffect, useState } from "react";

const translations: Record<string, [string, string]> = {
  Reservation: ["आरक्षण", "সংরক্ষণ"],
  "Undo removal of": ["वापस रखें", "ফেরান"],
  "s left to pay": ["s भुगतान का समय बचा है", "s বাকি আছে দাম দেওয়ার জন্য"],
  "Deadline reached. Check with the school desk.": [
    "समय समाप्त। स्कूल काउंटर पर संपर्क करें।",
    "সময় শেষ। স্কুলের কাউন্টারে যোগাযোগ করুন।",
  ],
  Booklists: ["पुस्तक सूचियाँ", "বইয়ের তালিকা"],
  "How it works": ["कैसे खरीदें", "কীভাবে কিনবেন"],
  "Find my order": ["ऑर्डर खोजें", "অর্ডার খুঁজুন"],
  "My order": ["मेरा ऑर्डर", "আমার অর্ডার"],
  "View set": ["सेट देखें", "সেট দেখুন"],
  "School bookshop": ["स्कूल की किताबें", "স্কুলের বই"],
  "School books,": ["स्कूल की किताबें,", "স্কুলের বই,"],
  "sorted.": ["एक जगह।", "এক জায়গায়।"],
  "Find your class booklist, keep the titles you need and collect your set at school.":
    [
      "अपनी कक्षा की सूची से ज़रूरी किताबें चुनें और स्कूल से लें।",
      "নিজের শ্রেণির তালিকা থেকে প্রয়োজনীয় বই বেছে নিয়ে স্কুল থেকে সংগ্রহ করুন।",
    ],
  Search: ["खोजें", "খুঁজুন"],
  "School or title": ["स्कूल या किताब", "স্কুল বা বই"],
  "Search school, title or language": [
    "स्कूल, किताब या भाषा खोजें",
    "স্কুল, বই বা ভাষা খুঁজুন",
  ],
  "Find your booklist": ["अपनी सूची खोजें", "আপনার তালিকা খুঁজুন"],
  "All schools": ["सभी स्कूल", "সব স্কুল"],
  "All classes": ["सभी कक्षाएँ", "সব শ্রেণি"],
  School: ["स्कूल", "স্কুল"],
  Class: ["कक्षा", "শ্রেণি"],
  "Clear filters": ["फ़िल्टर हटाएँ", "ফিল্টার সরান"],
  "Retry search": ["फिर खोजें", "আবার খুঁজুন"],
  Previous: ["पिछला", "আগের"],
  Page: ["पृष्ठ", "পৃষ্ঠা"],
  Next: ["अगला", "পরের"],
  "Booklists could not be loaded. Your orders are still available below.": [
    "सूचियाँ लोड नहीं हुईं। अपने ऑर्डर नीचे देखें।",
    "তালিকা লোড হয়নি। নিচে আপনার অর্ডার দেখুন।",
  ],
  "No matching booklists": ["कोई सूची नहीं मिली", "কোনও তালিকা মেলেনি"],
  "No collections are open right now": [
    "अभी कोई स्कूल ऑर्डर नहीं ले रहा है",
    "এখন কোনও স্কুল অর্ডার নিচ্ছে না",
  ],
  "Try a shorter title or clear the filters to see every school.": [
    "छोटा नाम खोजें या सभी स्कूल देखने के लिए फ़िल्टर हटाएँ।",
    "ছোট নাম দিয়ে খুঁজুন বা সব স্কুল দেখতে ফিল্টার সরান।",
  ],
  "Check with the school desk for the next collection. Existing orders can still be recovered.":
    [
      "अगली तारीख स्कूल से पूछें। पुराने ऑर्डर अभी भी खोले जा सकते हैं।",
      "পরের তারিখ স্কুলে জেনে নিন। আগের অর্ডার এখনও খুলতে পারবেন।",
    ],
  "Looking up school lists…": ["सूचियाँ खोज रहे हैं…", "তালিকা খোঁজা হচ্ছে…"],
  "Search unavailable": ["खोज उपलब्ध नहीं है", "এখন খোঁজা যাচ্ছে না"],
  "published booklists": ["प्रकाशित सूचियाँ", "প্রকাশিত তালিকা"],
  "Pay cash at school": ["स्कूल में नकद दें", "স্কুলে নগদ দিন"],
  "in set": ["सेट में", "সেটে"],
  optional: ["वैकल्पिक", "ঐচ্ছিক"],
  "All optional": ["सभी वैकल्पिक", "সব ঐচ্ছিক"],
  "Complete set": ["पूरा सेट", "সম্পূর্ণ সেট"],
  Books: ["किताबें", "বই"],
  Stationery: ["लेखन सामग्री", "স্টেশনারি"],
  "School set": ["स्कूल का सेट", "স্কুলের সেট"],
  "View estimate ↓": ["कुल देखें ↓", "মোট দেখুন ↓"],
  "Already have a book? Check the edition before removing it. Optional items are yours to add.":
    [
      "किताब पहले से है? हटाने से पहले संस्करण जाँचें। चाहें तो वैकल्पिक सामान जोड़ें।",
      "বই আগে থেকেই আছে? বাদ দেওয়ার আগে সংস্করণ মিলিয়ে নিন। ইচ্ছেমতো ঐচ্ছিক জিনিস যোগ করুন।",
    ],
  titles: ["शीर्षक", "শিরোনাম"],
  "Current list": ["वर्तमान सूची", "বর্তমান তালিকা"],
  "No matching titles.": ["कोई किताब नहीं मिली।", "কোনও বই মেলেনি।"],
  "Reset filters": ["फ़िल्टर हटाएँ", "ফিল্টার সরান"],
  "Find a book or edition": ["किताब या संस्करण", "বই বা সংস্করণ"],
  All: ["सभी", "সব"],
  Included: ["चुने गए", "নির্বাচিত"],
  Optional: ["वैकल्पिक", "ঐচ্ছিক"],
  Excluded: ["हटाए गए", "বাদ দেওয়া"],
  each: ["प्रति प्रति", "প্রতিটি"],
  "Your selection": ["आपकी पसंद", "আপনার পছন্দ"],
  selected: ["चयनित", "বাছাই করা"],
  Includes: ["इनमें", "এর মধ্যে"],
  "of optional items": ["वैकल्पिक हैं", "ঐচ্ছিক"],
  "left out ·": ["हटाए ·", "বাদ ·"],
  less: ["कम", "কম"],
  "Due online": ["ऑनलाइन भुगतान", "অনলাইনে প্রদেয়"],
  Estimate: ["अनुमानित कुल", "আনুমানিক মোট"],
  "Include at least one item to continue.": [
    "कम से कम एक वस्तु चुनें।",
    "অন্তত একটি জিনিস বেছে নিন।",
  ],
  "Review quote": ["राशि जाँचें", "দাম যাচাই করুন"],
  "Check the final amount before submitting. Your school reviews the order before reserving copies. Pay cash at school.":
    [
      "भेजने से पहले राशि जाँचें। स्कूल की मंज़ूरी के बाद ही किताबें आरक्षित होंगी। स्कूल में नकद दें।",
      "পাঠানোর আগে দাম যাচাই করুন। স্কুল অনুমোদন দিলে বই সংরক্ষিত হবে। স্কুলে নগদ দিন।",
    ],
  "Cash payment deadline ·": ["नकद देने की समय सीमा ·", "নগদ দেওয়ার শেষ সময় ·"],
  Remove: ["हटाएँ", "বাদ দিন"],
  Add: ["जोड़ें", "যোগ করুন"],
  Undo: ["वापस रखें", "ফেরান"],
  copy: ["प्रति", "কপি"],
  copies: ["प्रतियाँ", "কপি"],
  Booklist: ["पुस्तक सूची", "বইয়ের তালিকা"],
  "School review": ["स्कूल की जाँच", "স্কুলের যাচাই"],
  Payment: ["भुगतान", "পেমেন্ট"],
  Collection: ["संग्रह", "সংগ্রহ"],
  "Collection guide": ["संग्रह की जानकारी", "সংগ্রহের তথ্য"],
  "Choose your list": ["सूची चुनें", "তালিকা বাছুন"],
  "Match the school, class and languages. Remove books you own and add any extras.":
    [
      "स्कूल, कक्षा और भाषा मिलाएँ। अपनी मौजूदा किताबें हटाएँ और ज़रूरी सामान जोड़ें।",
      "স্কুল, শ্রেণি ও ভাষা মিলিয়ে নিন। যে বইগুলি আছে বাদ দিন ও প্রয়োজনীয় জিনিস যোগ করুন।",
    ],
  "Review your quote": ["राशि जाँचें", "দাম যাচাই করুন"],
  "Save your order details. Submit the quote and wait for your school to approve it.":
    [
      "ऑर्डर का विवरण सहेजें। ऑर्डर भेजकर स्कूल की मंज़ूरी की प्रतीक्षा करें।",
      "অর্ডারের তথ্য রাখুন। পাঠিয়ে স্কুলের অনুমোদনের জন্য অপেক্ষা করুন।",
    ],
  "Pay and collect": ["भुगतान करें और लें", "দাম দিয়ে সংগ্রহ করুন"],
  "Pay the cashier at school before the deadline. Use your pickup code at the packing desk.":
    [
      "समय सीमा से पहले स्कूल में नकद दें। पैकिंग काउंटर पर कोड दिखाएँ।",
      "সময়সীমার আগে স্কুলে নগদ দিন। প্যাকিং কাউন্টারে কোড দেখান।",
    ],
  "How do I order for another child?": [
    "दूसरे बच्चे के लिए कैसे खरीदें?",
    "আরেক সন্তানের জন্য কীভাবে কিনব?",
  ],
  "Choose “Switch or add order”, save the current order’s reference and secret, then start another order. Use “Find my order” to see your orders on this device. Clear the family session before sharing your phone.":
    [
      "ऑर्डर बदलें या जोड़ें चुनें। पहले संदर्भ और गुप्त कोड सहेजें, फिर नया ऑर्डर शुरू करें। फ़ोन साझा करने से पहले सत्र बंद करें।",
      "অর্ডার বদলান বা যোগ করুন বাছুন। রেফারেন্স ও গোপন কোড রেখে নতুন অর্ডার করুন। ফোন অন্যকে দেওয়ার আগে সেশন বন্ধ করুন।",
    ],
  "When is my set reserved?": ["सेट कब आरक्षित होगा?", "সেট কখন সংরক্ষিত হয়?"],
  "Review the quote and submit it to your school. A reservation starts once staff approve your order. Check the deadline on your order before visiting the desk.":
    [
      "राशि जाँचकर स्कूल को भेजें। मंज़ूरी के बाद आरक्षण शुरू होता है। काउंटर पर जाने से पहले समय सीमा जाँचें।",
      "দাম যাচাই করে স্কুলে পাঠান। অনুমোদনের পর সংরক্ষণ শুরু হয়। কাউন্টারে যাওয়ার আগে সময়সীমা দেখুন।",
    ],
  "Where do I pay and collect my books?": [
    "भुगतान और संग्रह कहाँ करें?",
    "কোথায় দাম দেব ও বই নেব?",
  ],
  "Choose cash at pickup and pay the school cashier before the hold expires. Once your set is packed, generate a pickup code and show it to the collection desk. Generate a new code for any remaining items.":
    [
      "समय सीमा से पहले स्कूल में नकद दें। पैकिंग के बाद संग्रह कोड बनाकर काउंटर पर दिखाएँ। बाकी किताबों के लिए नया कोड बनाएँ।",
      "সময়সীমার আগে স্কুলে নগদ দিন। প্যাকিং হলে সংগ্রহ কোড তৈরি করে কাউন্টারে দেখান। বাকি বইয়ের জন্য নতুন কোড তৈরি করুন।",
    ],
  "How do I return to my order?": [
    "ऑर्डर फिर कैसे खोलें?",
    "অর্ডার আবার কীভাবে খুলব?",
  ],
  "Save the order reference and private restore secret when you review the quote. On another device, choose “Recover an existing order” and enter both. Save the new secret after recovery. Keep it private, even at pickup.":
    [
      "संदर्भ और गुप्त कोड सहेजें। दूसरे फ़ोन पर पुराना ऑर्डर खोलें चुनकर दोनों भरें। नया कोड सहेजें। संग्रह के समय भी इसे साझा न करें।",
      "রেফারেন্স ও গোপন কোড রাখুন। অন্য ফোনে আগের অর্ডার খুলুন বেছে দুটোই দিন। নতুন কোড রেখে দিন। বই নেওয়ার সময়ও তা কাউকে দেবেন না।",
    ],
  "Choose…": ["चुनें…", "বেছে নিন…"],
  "Orders on this device": ["इस फ़ोन पर ऑर्डर", "এই ফোনের অর্ডার"],
  "No orders found in this session. Use your order reference and private restore secret below.":
    [
      "कोई ऑर्डर नहीं मिला। नीचे संदर्भ और गुप्त कोड भरें।",
      "কোনও অর্ডার নেই। নিচে রেফারেন্স ও গোপন কোড দিন।",
    ],
  "Open orders and the last 20 finished orders in this family session. Each order has its own restore secret and pickup code.":
    [
      "इस सत्र के खुले और पिछले 20 पूरे ऑर्डर। हर ऑर्डर का अलग गुप्त कोड और संग्रह कोड है।",
      "এই সেশনের চলতি ও শেষ ২০টি সম্পূর্ণ অর্ডার। প্রতিটির গোপন কোড ও সংগ্রহ কোড আলাদা।",
    ],
  "I saved this order’s reference and private restore secret before leaving.": [
    "मैंने इस ऑर्डर का संदर्भ और गुप्त कोड सहेज लिया है।",
    "আমি অর্ডারের রেফারেন্স ও গোপন কোড রেখে দিয়েছি।",
  ],
  Current: ["वर्तमान", "বর্তমান"],
  Open: ["खोलें", "খুলুন"],
  "Start another order": ["नया ऑर्डर करें", "নতুন অর্ডার করুন"],
  "Clear family session": ["सत्र बंद करें", "পরিবারের সেশন বন্ধ করুন"],
  "Refresh orders": ["ऑर्डर फिर लोड करें", "অর্ডার আবার দেখুন"],
  "Hide orders": ["ऑर्डर छिपाएँ", "অর্ডার লুকান"],
  "← Browse all booklists": ["← सभी सूचियाँ", "← সব তালিকা"],
  "Reopen order": ["ऑर्डर फिर खोलें", "অর্ডার আবার খুলুন"],
  Retry: ["फिर कोशिश करें", "আবার চেষ্টা করুন"],
  "Browse booklists instead": ["पुस्तक सूचियाँ देखें", "বইয়ের তালিকা দেখুন"],
  "Recover an existing order": ["पुराना ऑर्डर खोलें", "আগের অর্ডার খুলুন"],
  "This order will join any family orders on this device. Use a private device. Recovery cancels the previous secret and pickup code.":
    [
      "निजी फ़ोन का उपयोग करें। ऑर्डर इस सत्र से जुड़ जाएगा। पुराना गुप्त कोड और संग्रह कोड रद्द होंगे।",
      "নিজের ফোন ব্যবহার করুন। অর্ডারটি এই সেশনে যোগ হবে। আগের গোপন কোড ও সংগ্রহ কোড বাতিল হবে।",
    ],
  "Order reference": ["ऑर्डर संदर्भ", "অর্ডার রেফারেন্স"],
  "Private restore secret": ["ऑर्डर खोलने का गुप्त कोड", "অর্ডার খোলার গোপন কোড"],
  "Recover order": ["ऑर्डर खोलें", "অর্ডার খুলুন"],
  "Keep this separate from your pickup code. It disappears when you leave this page.":
    [
      "इसे संग्रह कोड से अलग रखें। पेज छोड़ने पर यह नहीं दिखेगा।",
      "সংগ্রহ কোড থেকে আলাদা রাখুন। এই পাতা ছাড়লে এটি আর দেখা যাবে না।",
    ],
  "Replace restore secret": ["नया गुप्त कोड बनाएँ", "নতুন গোপন কোড তৈরি করুন"],
  "Your school has changed the booklist.": [
    "स्कूल ने सूची बदल दी है।",
    "স্কুল তালিকা বদলেছে।",
  ],
  "Choose updated booklist": ["नई सूची चुनें", "নতুন তালিকা বাছুন"],
  "Choose your booklist": ["अपनी सूची चुनें", "আপনার তালিকা বাছুন"],
  "Loading the school booklists…": ["सूचियाँ लोड हो रही हैं…", "তালিকা লোড হচ্ছে…"],
  "We couldn’t load this school’s booklists.": [
    "इस स्कूल की सूची लोड नहीं हुई।",
    "এই স্কুলের তালিকা লোড হয়নি।",
  ],
  "Retry booklists": ["सूचियाँ फिर लोड करें", "আবার তালিকা দেখুন"],
  "Second language ·": ["दूसरी भाषा ·", "দ্বিতীয় ভাষা ·"],
  "Third language ·": ["तीसरी भाषा ·", "তৃতীয় ভাষা ·"],
  "Second language": ["दूसरी भाषा", "দ্বিতীয় ভাষা"],
  "Third language": ["तीसरी भाषा", "তৃতীয় ভাষা"],
  "Previous quote · for reference only": [
    "पुरानी राशि · केवल जानकारी के लिए",
    "আগের দাম · শুধু তথ্যের জন্য",
  ],
  "Nothing is due online. Approval reserves these books for 15 minutes. Pay cash at the school desk during that time.":
    [
      "ऑनलाइन कोई राशि देय नहीं है। मंज़ूरी के बाद 15 मिनट के भीतर स्कूल में नकद दें।",
      "অনলাইনে কিছু দিতে হবে না। অনুমোদনের পর ১৫ মিনিটের মধ্যে স্কুলে নগদ দিন।",
    ],
  "Removed ·": ["हटाए ·", "বাদ ·"],
  "Order total": ["कुल राशि", "মোট দাম"],
  "What changed": ["क्या बदला", "যা বদলেছে"],
  "Previous total": ["पुरानी राशि", "আগের মোট"],
  "Accept revised quote": ["नई राशि स्वीकार करें", "নতুন দাম মেনে নিন"],
  "Change approved items": ["मंज़ूर सामान बदलें", "অনুমোদিত জিনিস বদলান"],
  "Release hold and revise": ["आरक्षण छोड़ें और बदलें", "সংরক্ষণ ছেড়ে বদলান"],
  "Cash receipt ·": ["नकद रसीद ·", "নগদ রসিদ ·"],
  Invoice: ["बिल", "বিল"],
  "Print collection summary": ["संग्रह विवरण प्रिंट करें", "সংগ্রহের বিবরণ প্রিন্ট করুন"],
  "Accept this quote and submit": ["राशि स्वीकार कर भेजें", "দাম মেনে পাঠান"],
  "Edit booklist": ["सूची बदलें", "তালিকা বদলান"],
  "Cash still due": ["नकद देना बाकी है", "নগদ দেওয়া বাকি"],
  "Pay cash at pickup": ["संग्रह के समय नकद दें", "সংগ্রহের সময় নগদ দিন"],
  "Still to collect": ["लेना बाकी है", "সংগ্রহ বাকি"],
  "Pickup code ·": ["संग्रह कोड ·", "সংগ্রহ কোড ·"],
  "pickup code": ["संग्रह कोड", "সংগ্রহ কোড"],
  Withdraw: ["ऑर्डर रद्द करें", "অর্ডার বাতিল করুন"],
  "Reason for withdrawing": ["रद्द करने का कारण", "বাতিলের কারণ"],
  "This cancels the order and releases any reserved copies.": [
    "ऑर्डर और आरक्षण रद्द होंगे।",
    "অর্ডার ও সংরক্ষণ বাতিল হবে।",
  ],
  "Confirm withdrawal": ["रद्द करने की पुष्टि करें", "বাতিল নিশ্চিত করুন"],
  "Keep order": ["ऑर्डर रखें", "অর্ডার রাখুন"],
  "Clear this device": ["इस फ़ोन से सत्र हटाएँ", "এই ফোন থেকে সেশন সরান"],
  "Go back": ["वापस", "ফিরে যান"],
  "Switch or add order": ["ऑर्डर बदलें या जोड़ें", "অর্ডার বদলান বা যোগ করুন"],
  "Show orders on this device": ["इस फ़ोन के ऑर्डर देखें", "এই ফোনের অর্ডার দেখুন"],
  "Save your private restore secret": ["गुप्त कोड सहेजें", "গোপন কোড রাখুন"],
  "Need a new restore secret?": ["नया गुप्त कोड चाहिए?", "নতুন গোপন কোড চান?"],
  "Copy reference": ["संदर्भ कॉपी करें", "রেফারেন্স কপি করুন"],
  "Copy secret": ["गुप्त कोड कॉपी करें", "গোপন কোড কপি করুন"],
  Copied: ["कॉपी हो गया", "কপি হয়েছে"],
  Packed: ["पैक हो गया", "প্যাক করা হয়েছে"],
  "Waiting for packing": ["पैकिंग बाकी है", "প্যাকিং বাকি"],
  "Pickup details": ["संग्रह की जानकारी", "সংগ্রহের তথ্য"],
  "Help desk": ["सहायता", "সহায়তা"],
  "Review your selection and save your private restore secret before you submit.":
    [
      "भेजने से पहले सामान जाँचें और गुप्त कोड सहेजें।",
      "পাঠানোর আগে জিনিস যাচাই করুন ও গোপন কোড রেখে দিন।",
    ],
  "Review the new quote. Your items are not reserved yet.": [
    "नई राशि जाँचें। आरक्षण बाकी है।",
    "নতুন দাম দেখুন। এখনও সংরক্ষণ হয়নি।",
  ],
  "Waiting for school review.": ["स्कूल की जाँच बाकी है।", "স্কুলের যাচাই বাকি।"],
  "A staff member is checking your order.": [
    "आपका ऑर्डर जाँचा जा रहा है।",
    "আপনার অর্ডার যাচাই হচ্ছে।",
  ],
  "Choose cash and pay the cashier before your hold ends.": [
    "नकद चुनें और समय सीमा के पहले भुगतान करें।",
    "নগদ বেছে সময়সীমার আগে দাম দিন।",
  ],
  "Cash received. Collect your items from the packing desk.": [
    "नकद मिल गया। पैकिंग काउंटर से सामान लें।",
    "নগদ পাওয়া গেছে। প্যাকিং কাউন্টার থেকে সংগ্রহ করুন।",
  ],
  "Some items remain. Generate a fresh code at your next pickup.": [
    "कुछ सामान बाकी है। अगली बार नया कोड बनाएँ।",
    "কিছু জিনিস বাকি। পরের বার নতুন কোড তৈরি করুন।",
  ],
  "All items collected. Check your invoice before leaving.": [
    "सारा सामान मिल गया। बिल जाँचें।",
    "সব সংগ্রহ হয়েছে। বিল মিলিয়ে দেখুন।",
  ],
  "Order cancelled.": ["ऑर्डर रद्द हुआ।", "অর্ডার বাতিল হয়েছে।"],
  "Hold expired. Contact the school desk.": [
    "समय समाप्त। स्कूल काउंटर पर संपर्क करें।",
    "সময় শেষ। স্কুলের কাউন্টারে যোগাযোগ করুন।",
  ],
};
type Language = "en" | "hi" | "bn";
const Locale = createContext({
  lang: "en" as Language,
  set: (_lang: Language) => {},
});
export function useText() {
  const { lang } = useContext(Locale);
  return (s: string) =>
    lang === "en" ? s : (translations[s]?.[lang === "hi" ? 0 : 1] ?? s);
}
export function Languages({ children }: { children: React.ReactNode }) {
  const [lang, change] = useState<Language>("en");
  useEffect(() => {
    try {
      const saved = localStorage.getItem("nbbh:language");
      if (saved === "bn" || saved === "hi") change(saved);
    } catch {}
  }, []);
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);
  const set = (value: Language) => {
    change(value);
    try {
      localStorage.setItem("nbbh:language", value);
    } catch {}
  };
  return <Locale.Provider value={{ lang, set }}>{children}</Locale.Provider>;
}
export function LanguageSelect() {
  const { lang, set } = useContext(Locale);
  return (
    <select
      className="languageSelect"
      aria-label="Language / भाषा / ভাষা"
      value={lang}
      onChange={(e) => set(e.target.value as Language)}
    >
      <option value="en" lang="en">
        English
      </option>
      <option value="hi" lang="hi">
        हिन्दी
      </option>
      <option value="bn" lang="bn">
        বাংলা
      </option>
    </select>
  );
}
