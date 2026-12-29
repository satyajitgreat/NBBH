import React, { createContext, useContext, useEffect, useState } from "react";

const translations: Record<string, [string, string]> = {
  "Online": ["ऑनलाइन","অনলাইন"],
  "Offline": ["ऑफ़लाइन","অফলাইন"],
  "Paid pickups only. New payments are paused.": ["केवल पहले से भुगतान किए गए ऑर्डर लें। नए भुगतान रुके हैं।","শুধু আগে টাকা দেওয়া অর্ডার সংগ্রহ করুন। নতুন পেমেন্ট আপাতত বন্ধ।"],
  "Transactions and pickups are paused. Keep your receipts and check order status.": ["लेनदेन और वितरण रुके हैं। रसीदें रखें और ऑर्डर की स्थिति जाँचें।","লেনদেন ও সংগ্রহ স্থগিত। রসিদ রাখুন ও অর্ডারের অবস্থা দেখুন।"],
  "Cannot verify service status. Check with staff before exchanging money or books.": ["सेवा की स्थिति की पुष्टि नहीं हुई। पैसे या किताबों के लेनदेन से पहले कर्मचारी से पूछें।","পরিষেবার অবস্থা যাচাই করা যাচ্ছে না। টাকা বা বই দেওয়া নেওয়ার আগে কর্মীদের জিজ্ঞাসা করুন।"],
  "Offline. Reconnect to verify status before collecting money or handing over books.": ["ऑफ़लाइन हैं। नकद लेने या किताबें देने से पहले दोबारा जुड़कर स्थिति जाँचें।","অফলাইন। টাকা নেওয়া বা বই দেওয়ার আগে আবার সংযোগ করে অবস্থা যাচাই করুন।"],
  "Select the text to copy it": ["कॉपी करने के लिए पाठ चुनें","কপি করতে লেখাটি বাছুন"],
  "Skip to school order": ["स्कूल के ऑर्डर पर जाएँ","স্কুলের অর্ডারে যান"],
  "Navin Bharati Book House · My order": ["Navin Bharati Book House · मेरा ऑर्डर","Navin Bharati Book House · আমার অর্ডার"],
  "Navin Bharati Book House home": ["Navin Bharati Book House का मुख्य पृष्ठ","Navin Bharati Book House প্রথম পাতা"],
  "Case": ["मामला","অভিযোগ"],
  "reviewed. Generate a new code for collection.": ["की जाँच हो गई। वितरण के लिए नया कोड बनाएँ।","যাচাই হয়েছে। সংগ্রহের জন্য নতুন কোড তৈরি করুন।"],
  "Removed": ["हटाया गया","বাদ দেওয়া হয়েছে"],
  "Added": ["जोड़ा गया","যোগ করা হয়েছে"],
  "Open order": ["ऑर्डर खोलें","অর্ডার খুলুন"],
  "Ref": ["संदर्भ","রেফারেন্স"],
  "Combined child orders, receipts and refund help": ["बच्चों का संयुक्त ऑर्डर, रसीदें और धनवापसी में सहायता","সন্তানদের একসঙ্গে অর্ডার, রসিদ ও টাকা ফেরতের সহায়তা"],
  "Your school order": ["आपका स्कूल ऑर्डर","আপনার স্কুলের অর্ডার"],
  "If you lost your saved secret, replace it here. This cancels the old secret and any existing pickup code. Save the new secret immediately.": ["गुप्त कोड खो गया हो तो यहाँ नया बनाएँ। पुराना गुप्त कोड और वितरण कोड रद्द होंगे। नया गुप्त कोड तुरंत सहेजें।","গোপন কোড হারালে এখানে নতুনটি নিন। পুরনো গোপন কোড ও সংগ্রহ কোড বাতিল হবে। নতুন গোপন কোড সঙ্গে সঙ্গে রাখুন।"],
  "Choose your class again and check the new items. Your order reference stays the same. You will need to accept a new quote.": ["फिर से कक्षा चुनकर नया सामान जाँचें। ऑर्डर संख्या वही रहेगी। नई राशि स्वीकार करनी होगी।","আবার শ্রেণি বেছে নতুন জিনিস যাচাই করুন। অর্ডার নম্বর একই থাকবে। নতুন দাম মেনে নিতে হবে।"],
  "Use collection details to review each child’s set separately.": ["हर बच्चे का सेट अलग से जाँचने के लिए वितरण विवरण खोलें।","প্রতিটি সন্তানের সেট আলাদা করে দেখতে সংগ্রহের বিবরণ খুলুন।"],
  "A newer list is available. Your reservation covers the items below until the deadline. Check the edition with the school before paying.": ["नई सूची उपलब्ध है। नीचे का सामान समय सीमा तक आरक्षित है। भुगतान से पहले स्कूल से संस्करण जाँचें।","নতুন তালিকা এসেছে। নীচের জিনিসগুলি সময়সীমা পর্যন্ত সংরক্ষিত। দাম দেওয়ার আগে স্কুলের সঙ্গে সংস্করণ মিলিয়ে নিন।"],
  "No booklists have been published for this school yet. Check with the school desk.": ["इस स्कूल की पुस्तक सूची अभी प्रकाशित नहीं हुई। स्कूल काउंटर पर पूछें।","এই স্কুলের বইয়ের তালিকা এখনও প্রকাশিত হয়নি। স্কুলের কাউন্টারে জিজ্ঞাসা করুন।"],
  "This school is no longer accepting orders. Choose an open booklist or find an existing order.": ["इस स्कूल में नए ऑर्डर बंद हैं। उपलब्ध सूची चुनें या पुराना ऑर्डर खोजें।","এই স্কুলে নতুন অর্ডার বন্ধ। চালু তালিকা বাছুন বা পুরনো অর্ডার খুঁজুন।"],
  "This booklist has changed. Please choose the current list for your class.": ["सूची बदल गई है। अपनी कक्षा की वर्तमान सूची चुनें।","তালিকা বদলেছে। আপনার শ্রেণির বর্তমান তালিকা বাছুন।"],
  "The school has published a new booklist. Check the updated order below.": ["स्कूल ने नई सूची जारी की है। नीचे बदला हुआ ऑर्डर जाँचें।","স্কুল নতুন তালিকা প্রকাশ করেছে। নীচে বদলানো অর্ডারটি যাচাই করুন।"],
  "We refreshed your order after an interrupted or conflicting change. Check its status below before trying again.": ["बदलाव में रुकावट के बाद ऑर्डर फिर लोड हुआ। दोबारा कोशिश से पहले नीचे स्थिति जाँचें।","পরিবর্তনে বাধা আসায় অর্ডার আবার খোলা হয়েছে। আবার চেষ্টা করার আগে নীচে অবস্থা দেখুন।"],
  "m ": [" मिनट "," মিনিট "],
  "title": ["शीर्षक","শিরোনাম"],
  "Book": ["किताब","বই"],
  "Section": ["अनुभाग","শাখা"],
  "Show titles": ["शीर्षक दिखाएँ","শিরোনাম দেখান"],
  "Search this set": ["इस सेट में खोजें","এই সেটে খুঁজুন"],
  "Order progress": ["ऑर्डर की प्रगति","অর্ডারের অগ্রগতি"],
  "No active events": ["अभी कोई सक्रिय कार्यक्रम नहीं है","এখন কোনো সক্রিয় অনুষ্ঠান নেই"],
  "Choose set for child": ["बच्चे के लिए सेट चुनें","সন্তানের জন্য সেট বেছে নিন"],
  "Subtotal": ["उप-योग","উপমোট"],
  "Browser storage unavailable. Save your order reference and private restore secret before leaving.": ["ब्राउज़र में सहेजना संभव नहीं है। जाने से पहले अपना ऑर्डर नंबर और निजी रिकवरी कोड लिख लें।","ব্রাউজারে সংরক্ষণ করা যাচ্ছে না। বেরোনোর আগে অর্ডার নম্বর ও ব্যক্তিগত পুনরুদ্ধার কোড লিখে রাখুন।"],
  "Working…": ["काम जारी है…","কাজ চলছে…"],
  "The school list could not be loaded. Please retry.": ["स्कूल सूची नहीं खुली। फिर कोशिश करें।","স্কুলের তালিকা খোলা যায়নি। আবার চেষ্টা করুন।"],
  "This browser cannot remember orders. Save your reference and private restore secret before leaving.": ["यह ब्राउज़र ऑर्डर याद नहीं रख सकता। जाने से पहले ऑर्डर संख्या और गुप्त कुंजी सहेजें।","এই ব্রাউজার অর্ডার ধরে রাখতে পারে না। যাওয়ার আগে অর্ডার নম্বর ও গোপন চাবি রাখুন।"],
  "Transactions are paused for an incident review. Do not collect or pay cash. Preserve offline receipts and check the last recorded status.": ["जाँच के दौरान लेनदेन रुके हैं। नकद न लें या दें। ऑफलाइन रसीदें रखें और अंतिम स्थिति जाँचें।","তদন্ত চলাকালীন লেনদেন স্থগিত। নগদ নেবেন না বা দেবেন না। অফলাইন রসিদ রেখে শেষ অবস্থা দেখুন।"],
  "A digital payment needs checking. Do not pay or collect cash again. Ask the payment desk to verify every attempt.": ["डिजिटल भुगतान की जाँच आवश्यक है। दोबारा नकद न दें या लें। भुगतान काउंटर से हर प्रयास जँचवाएँ।","ডিজিটাল পেমেন্ট যাচাই করতে হবে। আবার নগদ দেবেন না বা নেবেন না। কাউন্টারে প্রতিটি চেষ্টা যাচাই করান।"],
  "Connection lost. Verify status before retrying.": ["संपर्क टूटा। फिर कोशिश से पहले स्थिति जाँचें।","সংযোগ বিচ্ছিন্ন। আবার চেষ্টা করার আগে অবস্থা দেখুন।"],
  "Failed to fetch": ["संपर्क टूटा। फिर कोशिश से पहले स्थिति जाँचें।","সংযোগ বিচ্ছিন্ন। আবার চেষ্টা করার আগে অবস্থা দেখুন।"],
  "Keep at least one item in each set.": ["हर सेट में कम से कम एक सामान रखें।","প্রতি সেটে অন্তত একটি সামগ্রী রাখুন।"],
  "Use a new quote to add items after approval.": ["मंज़ूरी के बाद सामान जोड़ने के लिए नई राशि माँगें।","অনুমোদনের পরে সামগ্রী যোগ করতে নতুন দাম চান।"],
  "This preview is out of date. Check the current order and preview again.": ["यह पूर्वावलोकन पुराना है। मौजूदा ऑर्डर जाँचकर फिर देखें।","এই প্রাকদর্শন পুরনো। বর্তমান অর্ডার যাচাই করে আবার দেখুন।"],
  "I can only help with NAVIN BHARATI BOOK HOUSE orders and services. Use one exact title or SKU from this set.": ["मैं केवल NAVIN BHARATI BOOK HOUSE के ऑर्डर और सेवाओं में मदद कर सकता हूँ। सेट से एक सटीक नाम या SKU दें।","শুধু NAVIN BHARATI BOOK HOUSE-এর অর্ডার ও পরিষেবায় সাহায্য করতে পারি। সেটের সঠিক নাম বা SKU দিন।"],
  "Review a change by title or SKU": ["नाम या SKU से बदलाव जाँचें","নাম বা SKU দিয়ে পরিবর্তন দেখুন"],
  "Enter “remove” followed by the exact title or SKU. You can also write “BK3 हटाएँ” or “BK3 বাদ দিন”.": ["सटीक नाम या SKU के बाद ‘हटाएँ’ लिखें, जैसे ‘BK3 हटाएँ’।","সঠিক নাম বা SKU লিখে ‘বাদ দিন’ লিখুন, যেমন ‘BK3 বাদ দিন’।"],
  "A confirmed change releases all holds for a fresh review.": ["बदलाव की पुष्टि करने से सभी आरक्षण हटेंगे और नई जाँच होगी।","পরিবর্তন নিশ্চিত করলে সব সংরক্ষণ ছাড়া হবে ও আবার যাচাই হবে।"],
  "Use “restore” to add back a title removed from this set.": ["हटाई किताब फिर जोड़ने के लिए ‘restore’ लिखें।","বাদ দেওয়া বই আবার যোগ করতে ‘restore’ লিখুন।"],
  "Set to change": ["बदलाव के लिए सेट","পরিবর্তনের সেট"],
  "Change request": ["बदलाव का अनुरोध","পরিবর্তনের অনুরোধ"],
  "Preview set change": ["सेट का बदलाव देखें","সেটের পরিবর্তন দেখুন"],
  "Which edition?": ["कौन सा संस्करण?","কোন সংস্করণ?"],
  "Restore": ["फिर जोड़ें","ফেরান"],
  "after change": ["बदलाव के बाद","পরিবর্তনের পরে"],
  "Revised": ["संशोधित","পরিবর্তিত"],
  "Difference": ["अंतर","পার্থক্য"],
  "Review by": ["इस समय तक जाँचें","যাচাইয়ের সময়সীমা"],
  "You will still need to accept the updated quote.": ["नई राशि को अलग से स्वीकार करना होगा।","নতুন দাম আলাদাভাবে মেনে নিতে হবে।"],
  "Release holds and request revised quote": ["आरक्षण छोड़कर नई राशि माँगें","সংরক্ষণ ছেড়ে নতুন দাম চান"],
  "Apply to draft quote": ["मसौदे में लागू करें","খসড়ায় প্রয়োগ করুন"],
  "Discard preview": ["पूर्वावलोकन हटाएँ","প্রাকদর্শন বাদ দিন"],
  "Order changed. Reopen it before continuing.": ["ऑर्डर बदल गया। आगे बढ़ने से पहले फिर खोलें।","অর্ডার বদলেছে। এগোনোর আগে আবার খুলুন।"],
  "An existing case needs review. Do not pay or collect again.": ["मामले की जाँच बाकी है। दोबारा भुगतान या संग्रह न करें।","আগের সমস্যার যাচাই বাকি। আবার টাকা দেবেন না বা সংগ্রহ করবেন না।"],
  "Review the current quote before continuing.": ["आगे बढ़ने से पहले नई राशि जाँचें।","এগোনোর আগে বর্তমান দাম দেখুন।"],
  "The order could not be updated. Check its status or ask the service counter.": ["ऑर्डर अपडेट नहीं हुआ। स्थिति जाँचें या सेवा काउंटर पर पूछें।","অর্ডার আপডেট করা যায়নি। অবস্থা দেখুন বা কাউন্টারে জিজ্ঞাসা করুন।"],
  "Release this reservation and request a new quote?": ["आरक्षण छोड़कर नई राशि का अनुरोध करें?","সংরক্ষণ ছেড়ে নতুন দাম চাইবেন?"],
  "Release all family reservations and request a new quote?": ["परिवार के सभी आरक्षण छोड़कर नई राशि का अनुरोध करें?","পরিবারের সব সংরক্ষণ ছেড়ে নতুন দাম চাইবেন?"],
  "Pause pickup and request an independent check?": ["वितरण रोककर स्वतंत्र जाँच का अनुरोध करें?","সংগ্রহ স্থগিত করে আলাদা যাচাই চাইবেন?"],
  "Pause pickup and request repayment for this child only. Enter a reason.": ["वितरण रोककर केवल इस बच्चे के लिए धनवापसी माँगें। कारण लिखें।","সংগ্রহ স্থগিত করে শুধু এই সন্তানের জন্য টাকা ফেরত চান। কারণ লিখুন।"],
  "Pause pickup for review of the selected titles?": ["चुनी हुई किताबों की जाँच के लिए वितरण रोकें?","বাছাই করা বই যাচাইয়ের জন্য সংগ্রহ স্থগিত করবেন?"],
  "Request cash back for all uncollected books? Pickup will pause. Enter the reason.": ["सभी न ली गई किताबों के पैसे वापस माँगें? वितरण रुक जाएगा। कारण लिखें।","না নেওয়া সব বইয়ের টাকা ফেরত চাইবেন? সংগ্রহ স্থগিত হবে। কারণ লিখুন।"],
  "Why are you withdrawing?": ["ऑर्डर वापस लेने का कारण क्या है?","কেন অর্ডার বাতিল করছেন?"],
  "Report a payment or pickup problem": ["भुगतान या वितरण की समस्या बताएँ","পেমেন্ট বা সংগ্রহের সমস্যা জানান"],
  "Reporting a problem cancels your pickup code and pauses collection. Your payment and remaining items stay on record.": ["समस्या बताने पर वितरण कोड रद्द होगा और वितरण रुक जाएगा। भुगतान और शेष सामान का रिकॉर्ड रहेगा।","সমস্যা জানালে সংগ্রহ কোড বাতিল হবে ও সংগ্রহ স্থগিত থাকবে। পেমেন্ট ও বাকি সামগ্রীর হিসাব থাকবে।"],
  "Problem type": ["समस्या का प्रकार","সমস্যার ধরন"],
  "Payment or receipt": ["भुगतान या रसीद","পেমেন্ট বা রসিদ"],
  "Pickup or collection": ["सामान लेना","সামগ্রী সংগ্রহ"],
  "Missing or incorrect contents": ["गुम या गलत सामान","কম বা ভুল সামগ্রী"],
  "Pause pickup for review": ["जाँच के लिए वितरण रोकें","যাচাইয়ের জন্য সংগ্রহ স্থগিত করুন"],
  "Request a refund for selected titles": ["चुनी किताबों की धनवापसी माँगें","বাছাই করা বইয়ের টাকা ফেরত চান"],
  "Reason for selected refund": ["धनवापसी का कारण","ফেরতের কারণ"],
  "Submit selected titles": ["चुनी हुई किताबें भेजें","বাছাই করা বই জমা দিন"],
  "Request refund of uncollected items": ["न लिए गए सामान की धनवापसी माँगें","না নেওয়া সামগ্রীর টাকা ফেরত চান"],
  "Request refund for child": ["धनवापसी का अनुरोध, बच्चा","টাকা ফেরতের অনুরোধ, সন্তান"],
  "Tick items to remove. Changing the order releases the whole hold and requires a new approval.": ["हटाने का सामान चुनें। बदलाव से पूरा आरक्षण हटेगा और नई मंज़ूरी लेनी होगी।","বাদ দেওয়ার সামগ্রী বাছুন। অর্ডার বদলালে পুরো সংরক্ষণ ছাড়া হবে ও নতুন অনুমোদন লাগবে।"],
  "More than one list matches this selection. Confirm your booklist with the school before ordering.": ["एक से अधिक सूचियाँ मिलीं। ऑर्डर से पहले स्कूल से सही सूची की पुष्टि करें।","একাধিক তালিকা মিলেছে। অর্ডারের আগে স্কুল থেকে সঠিক তালিকা নিশ্চিত করুন।"],
  "The published list has changed. Choose the current list and review a fresh quote.": ["प्रकाशित सूची बदल गई है। मौजूदा सूची चुनकर नई राशि जाँचें।","প্রকাশিত তালিকা বদলেছে। বর্তমান তালিকা বেছে নতুন দাম দেখুন।"],
  "Save your order references and private restore secrets first. Clearing this device signs out all family orders in this browser.": ["पहले ऑर्डर संख्या और निजी कुंजियाँ सहेजें। इससे इस ब्राउज़र में परिवार के सभी ऑर्डर से साइन आउट होगा।","আগে অর্ডার নম্বর ও গোপন চাবি রাখুন। এই ব্রাউজার থেকে পরিবারের সব অর্ডার সাইন আউট হবে।"],
  "Print cash refund (PDF)": ["नकद वापसी की रसीद छापें (PDF)","নগদ ফেরতের রসিদ ছাপুন (PDF)"],
  "Change": ["छुट्टे","খুচরো"],
  "Generate pickup code": ["वितरण कोड बनाएँ","সংগ্রহ কোড তৈরি করুন"],
  "Replace pickup code": ["वितरण कोड बदलें","সংগ্রহ কোড বদলান"],
  "Generate refund code": ["धनवापसी कोड बनाएँ","ফেরতের কোড তৈরি করুন"],
  "Replace refund code": ["धनवापसी कोड बदलें","ফেরতের কোড বদলান"],
  "Refund code": ["धनवापसी कोड","ফেরতের কোড"],
  "At the cash counter, check the refund amount and show this code only to the cashier. It expires in five minutes. Replacing it cancels the previous code.": ["काउंटर पर धनवापसी की राशि जाँचें और कोड केवल कैशियर को दिखाएँ। यह पाँच मिनट में समाप्त होगा। नया कोड बनाते ही पुराना रद्द होगा।","কাউন্টারে ফেরতের টাকা মিলিয়ে শুধু ক্যাশিয়ারকে কোড দেখান। এটি পাঁচ মিনিটে শেষ হবে। নতুন কোড নিলে আগেরটি বাতিল হবে।"],
  "Refund declined": ["धनवापसी अस्वीकृत","ফেরত প্রত্যাখ্যাত"],
  "Payment under review. Do not pay again. Take your receipt or payment reference to the service counter.": ["भुगतान की जाँच चल रही है। दोबारा भुगतान न करें। रसीद या भुगतान संदर्भ सेवा काउंटर पर दिखाएँ।","পেমেন্ট যাচাই চলছে। আবার টাকা দেবেন না। রসিদ বা পেমেন্ট নম্বর পরিষেবা কাউন্টারে দেখান।"],
  "Pickup paused for independent review. Take your receipt to the service counter.": ["स्वतंत्र जाँच के लिए वितरण रुका है। सेवा काउंटर पर रसीद दिखाएँ।","আলাদা যাচাইয়ের জন্য সংগ্রহ স্থগিত। পরিষেবা কাউন্টারে রসিদ দেখান।"],
  "Pickup paused for access verification. Please visit the service counter.": ["पहचान की जाँच के लिए वितरण रुका है। सेवा काउंटर पर जाएँ।","পরিচয় যাচাইয়ের জন্য সংগ্রহ স্থগিত। পরিষেবা কাউন্টারে যান।"],
  "Pickup paused during refund review.": ["धनवापसी की जाँच के दौरान वितरण रुका है।","টাকা ফেরত যাচাইয়ের সময় সংগ্রহ স্থগিত।"],
  "Request revised family quote": ["परिवार की नई राशि माँगें","পরিবারের নতুন দাম চান"],
  "Cash refunded": ["नकद वापस","নগদ ফেরত"],
  "For returns, show this invoice ID and the original cash receipt at the counter.": ["वापसी के लिए काउंटर पर यह बिल संख्या और मूल नकद रसीद दिखाएँ।","ফেরতের জন্য কাউন্টারে এই বিল নম্বর ও মূল নগদ রসিদ দেখান।"],
  "Collected": ["प्राप्त","সংগৃহীত"],
  "Refunded": ["धनवापसी हुई","টাকা ফেরত হয়েছে"],
  "Change items for child": ["बच्चे का सामान बदलें","সন্তানের সামগ্রী বদলান"],
  "Remaining items": ["बाकी सामान","বাকি সামগ্রী"],
  "The school published a new booklist. Select your class and review a new quote.": [
    "स्कूल ने नई पुस्तक सूची जारी की है। अपनी कक्षा चुनकर नई कीमतें जाँचें।",
    "স্কুল নতুন বইয়ের তালিকা প্রকাশ করেছে। শ্রেণি বেছে নিয়ে নতুন দাম যাচাই করুন।",
  ],
  "Child": ["बच्चा","সন্তান"],
  "Cash receipt": ["नकद रसीद","নগদ রসিদ"],
  "Deadline": ["समय सीमा","সময়সীমা"],
  "We could not reopen this order. Retry or recover it with your private restore secret.": ["ऑर्डर फिर नहीं खुला। दोबारा कोशिश करें या निजी कुंजी से ऑर्डर वापस पाएँ।","অর্ডার খোলা যায়নি। আবার চেষ্টা করুন বা গোপন চাবি দিয়ে অর্ডার ফেরান।"],
  "Your family session ended. Reopen this page and use the order reference and restore secret.": ["सत्र समाप्त हो गया है। पन्ना फिर खोलें और ऑर्डर संख्या व गुप्त कुंजी भरें।","সেশন শেষ হয়েছে। পাতা আবার খুলে অর্ডার নম্বর ও গোপন চাবি দিন।"],
  "This order is no longer available here. Use its current restore secret to reopen it.": ["यह ऑर्डर अब यहाँ उपलब्ध नहीं है। इसे फिर खोलने के लिए इसकी मौजूदा गुप्त कुंजी का उपयोग करें।","এই অর্ডারটি এখানে আর দেখা যাচ্ছে না। আবার খুলতে এর বর্তমান গোপন চাবি ব্যবহার করুন।"],
  "Status unknown. Reconnect and check this order before trying again.": ["स्थिति अज्ञात है। दोबारा कोशिश से पहले जुड़कर ऑर्डर जाँचें।","অবস্থা অজানা। আবার চেষ্টা করার আগে সংযোগ করে অর্ডার দেখুন।"],
  "No phone or printer? Copy the order reference and the following groups onto a private slip. Write once and keep it yourself. Never leave a copy at the desk.": ["ऑर्डर संख्या और नीचे के समूह निजी पर्ची पर लिखें। पर्ची अपने पास रखें। काउंटर पर कोई प्रति न छोड़ें।","অর্ডার নম্বর ও নীচের প্রতিটি অংশ গোপন চিরকুটে লিখুন। নিজের কাছে রাখুন। কাউন্টারে কপি রাখবেন না।"],
  "Check my handwritten slip": ["हाथ से लिखी पर्ची जाँचें","হাতে লেখা চিরকুট যাচাই করুন"],
  "Enter the details from your paper. This check stays on this device.": ["पर्ची का विवरण भरें। जाँच इसी उपकरण पर होगी।","চিরকুটের তথ্য দিন। যাচাই এই ডিভাইসেই হবে।"],
  "Reference on slip": ["पर्ची पर ऑर्डर संख्या","চিরকুটের অর্ডার নম্বর"],
  "Secret on slip": ["पर्ची पर गुप्त कुंजी","চিরকুটের গোপন চাবি"],
  "Verify my slip": ["पर्ची सत्यापित करें","চিরকুট মিলিয়ে দেখুন"],
  "The details did not match. Check the paper before leaving.": ["विवरण मेल नहीं खाता। जाने से पहले पर्ची जाँचें।","তথ্য মেলেনি। যাওয়ার আগে চিরকুট দেখুন।"],
  "Slip verified. Use Recover an existing order to return. Replace this slip after each recovery. Clear the family session before leaving a shared device.": ["पर्ची सही है। लौटने पर पुराना ऑर्डर वापस पाएँ चुनें। हर बार नई पर्ची बनाएँ। साझा उपकरण छोड़ने से पहले परिवार का सत्र बंद करें।","চিরকুট মিলেছে। ফিরতে আগের অর্ডার ফেরান বাছুন। প্রতিবার ফেরানোর পরে চিরকুট বদলান। অন্যের ডিভাইস ছাড়ার আগে পরিবারের সেশন শেষ করুন।"],
  "Show private slip again": ["निजी पर्ची फिर दिखाएँ","আবার চিরকুট দেখান"],
  "Save the private restore secret before switching. It will disappear. Continue?": ["बदलने से पहले गुप्त कुंजी सहेजें। यह हट जाएगी। आगे बढ़ें?","বদলানোর আগে গোপন চাবি রাখুন। এটি আর দেখা যাবে না। এগোবেন?"],
  "Save this restore secret before switching orders. Continue?": ["ऑर्डर बदलने से पहले गुप्त कुंजी सहेजें। आगे बढ़ें?","অর্ডার বদলানোর আগে গোপন চাবি রাখুন। এগোবেন?"],
  "Recovery starts a new session. Save all other restore secrets first. Continue?": ["नया सत्र शुरू होगा। पहले बाकी गुप्त कुंजियाँ सहेजें। आगे बढ़ें?","নতুন সেশন শুরু হবে। অন্য সব গোপন চাবি আগে রাখুন। এগোবেন?"],
  "Save your order reference and secret first. Clear this device?": ["पहले ऑर्डर संख्या और गुप्त कुंजी सहेजें। सत्र बंद करें?","আগে অর্ডার নম্বর ও গোপন চাবি রাখুন। সেশন শেষ করবেন?"],
  "Include this set and choose another child": ["यह सेट जोड़कर अगला बच्चा चुनें","এই সেটটি যোগ করে আরেকজন সন্তান বাছুন"],
  "The school changed a booklist. Choose every child's set again and review the new quote. Your order reference stays the same. The earlier quote below cannot be accepted.": ["स्कूल ने सूची बदली है। हर बच्चे का सेट दोबारा चुनकर नई राशि जाँचें। ऑर्डर संख्या वही रहेगी। पिछली राशि अब स्वीकार नहीं होगी।","স্কুল তালিকা বদলেছে। প্রত্যেক সন্তানের সেট আবার বেছে নতুন দাম দেখুন। অর্ডার নম্বর একই থাকবে। আগের দাম গ্রহণ করা যাবে না।"],
  "School collection": ["स्कूल वितरण","স্কুলে সংগ্রহ"],
  "Family bookshop": ["परिवार की पुस्तक दुकान","পরিবারের বইয়ের দোকান"],
  "Order your school set": ["स्कूल का सेट मँगाएँ","স্কুলের সেট অর্ডার করুন"],
  "Family orders": ["परिवार के ऑर्डर","পরিবারের অর্ডার"],
  "Order": ["ऑर्डर","অর্ডার"],
  "Each order has a separate quote, payment and pickup code. Save each restore secret before switching.": ["हर ऑर्डर का मूल्य, भुगतान और वितरण कोड अलग है। बदलने से पहले गुप्त कुंजी सहेजें।","প্রতিটি অর্ডারের দাম, পেমেন্ট ও সংগ্রহের কোড আলাদা। বদলানোর আগে গোপন চাবি রাখুন।"],
  "Add another child": ["एक और बच्चा जोड़ें","আরেকজন সন্তান যোগ করুন"],
  "Review items / Request changes": ["सामान जाँचें या बदलाव माँगें","বই দেখুন বা পরিবর্তন চান"],
  "Status unknown. Reconnect and check this order.": ["स्थिति अज्ञात है। फिर से जुड़कर ऑर्डर जाँचें।","অবস্থা অজানা। আবার সংযোগ করে অর্ডার দেখুন।"],
  "Retry saved order": ["सहेजा ऑर्डर फिर खोलें","সংরক্ষিত অর্ডার আবার খুলুন"],
  "Check your selection and review the total. No stock has been reserved.": ["चयन और कुल राशि जाँचें। अभी किताबें आरक्षित नहीं हैं।","নির্বাচন ও মোট দাম দেখুন। এখনও বই সংরক্ষিত হয়নি।"],
  "Select a school": ["स्कूल चुनें","স্কুল বাছুন"],
  "Print bill (PDF)": ["बिल छापें (PDF)","বিল ছাপুন (PDF)"],
  "Print original cash receipt (PDF)": ["मूल नकद रसीद छापें (PDF)","মূল নগদ রসিদ ছাপুন (PDF)"],
  "Pickup code": ["वितरण कोड","সংগ্রহের কোড"],
  "Loading…": ["लोड हो रहा है…","লোড হচ্ছে…"],
  "Cash returned for uncollected items. No further pickup is due.": ["जो सामान नहीं लिया गया उसके पैसे वापस कर दिए गए हैं। अब कुछ लेना बाकी नहीं है।","যে জিনিসগুলি নেননি তার টাকা ফেরত দেওয়া হয়েছে। আর কিছু নেওয়া বাকি নেই।"],
  "Payment under review. Do not pay again.": ["भुगतान की जाँच चल रही है। दोबारा भुगतान न करें।","পেমেন্ট যাচাই করা হচ্ছে। আবার টাকা দেবেন না।"],
  "Pickup paused. Open collection details to check the case.": ["सामान देने पर रोक है। स्थिति के लिए वितरण विवरण देखें।","বিতরণ স্থগিত আছে। অবস্থা জানতে সংগ্রহের বিবরণ দেখুন।"],
  "Collection complete. Some copies were refunded.": ["वितरण पूरा हुआ। कुछ प्रतियों के पैसे वापस कर दिए गए हैं।","সংগ্রহ সম্পূর্ণ। কিছু কপির টাকা ফেরত দেওয়া হয়েছে।"],
  "Collection details, receipts and refunds": ["वितरण विवरण, रसीदें और धनवापसी","সংগ্রহের বিবরণ, রসিদ ও ফেরত টাকা"],
  Reservation: ["आरक्षण", "সংরক্ষণ"],
  "Undo removal of": ["वापस रखें", "ফেরান"],
  "s left to pay": [" सेकंड भुगतान के लिए बाकी हैं", " সেকেন্ড বাকি আছে দাম দেওয়ার জন্য"],
  "Deadline reached. Check with the school desk.": [
    "समय समाप्त। स्कूल काउंटर पर संपर्क करें।",
    "সময় শেষ। স্কুলের কাউন্টারে যোগাযোগ করুন।",
  ],
  Booklists: ["पुस्तक सूचियाँ", "বইয়ের তালিকা"],
  "Study room": ["पढ़ाई कक्ष", "পড়ার ঘর"],
  "Study Room replay · Classes 1–12": [
    "पढ़ाई कक्ष की झलक · कक्षा 1–12",
    "পড়ার ঘরের ঝলক · শ্রেণি ১–১২",
  ],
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
  each: ["प्रत्येक", "প্রতিটি"],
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
  "For up to five children at one school, open Combined child orders, receipts and refund help. Choose a set and select Include this set and choose another child. Review the quote after the last set.": ["एक ही स्कूल के पाँच बच्चों तक के लिए संयुक्त ऑर्डर वाला लिंक खोलें। सेट चुनकर ‘यह सेट जोड़कर अगला बच्चा चुनें’ दबाएँ। आखिरी सेट के बाद पूरी राशि जाँचें।","একই স্কুলের সর্বোচ্চ পাঁচজন সন্তানের জন্য যৌথ অর্ডারের লিঙ্ক খুলুন। সেট বেছে ‘এই সেটটি যোগ করে আরেকজন সন্তান বাছুন’ চাপুন। শেষ সেটটির পর মোট দাম যাচাই করুন।"],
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
  DRAFT: ["मसौदा", "খসড়া"],
  SUBMITTED: ["जमा किया गया", "জমা দেওয়া হয়েছে"],
  IN_REVIEW: ["जाँच जारी है", "যাচাই চলছে"],
  REVISION_REQUIRED: ["बदलाव ज़रूरी है", "পরিবর্তন প্রয়োজন"],
  APPROVED: ["मंज़ूर", "অনুমোদিত"],
  FUNDED: ["भुगतान मिला", "টাকা পাওয়া গেছে"],
  PART_RELEASED: ["कुछ किताबें मिलीं", "কিছু বই সংগ্রহ হয়েছে"],
  REFUNDED: ["पैसे लौटाए गए", "টাকা ফেরত দেওয়া হয়েছে"],
  CLOSED: ["पूरा हुआ", "সম্পূর্ণ"],
  CANCELLED: ["रद्द हुआ", "বাতিল"],
  EXPIRED: ["समय समाप्त", "মেয়াদ শেষ"],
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
export function useLanguage() {
  return useContext(Locale).lang;
}
export function usePrintQuery(){
  const lang=useLanguage();
  return lang==="en"?"":"?lang="+lang;
}
export function useText() {
  const { lang } = useContext(Locale);
  return (s:string)=>{
    if(lang==="en")return s;
    const offset=lang==="hi"?0:1;
    if(Object.hasOwn(translations,s))return translations[s][offset];
    // Preserve the support reference on errors, without translating identifiers.
    const code=s.split(" · ")[0];
    if(!/^[A-Z][A-Z_]{2,}$/.test(code))return s;
    const label=code==="NO_ITEMS"?"Keep at least one item in each set."
      :["STALE_VERSION","INVALID_STATE","ALREADY_RELEASED"].includes(code)?"Order changed. Reopen it before continuing."
      :["CASE_OPEN","DISPUTE_OPEN","ACCESS_HOLD"].includes(code)?"An existing case needs review. Do not pay or collect again."
      :["RECIPE_REPLACED","REPRICE_REQUIRED","REQUOTE_REQUIRED"].includes(code)?"Review the current quote before continuing."
      :code==="UNAUTHENTICATED"?"Your family session ended. Reopen this page and use the order reference and restore secret."
      :null;
    if(!label)return s;
    return translations[label][offset]+" · "+s;
  };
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
