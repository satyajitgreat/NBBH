import { level, type Lesson, type Question } from "./types.ts";

type Text = [
  hint: string,
  simple: string,
  middle: string,
  advanced: string,
  example: string,
  check: string,
  choices: [string, string, string],
  reason: string,
];
// The first option is the key in the authoring format. Rotate before display.
type Topic = { id: string; matches: RegExp; en: Text; hi: Text };
const topics: Topic[] = [
  {
    id: "lever",
    matches:
      /\blevers?\b.*(?:work|lift|load|pivot|force|effort|help)|\b(?:what is|explain) (?:a )?lever\b|(?:लीवर|उत्तोलक).*(?:बल|उठा|काम|क्या)/iu,
    en: [
      "Picture a seesaw. Where would you sit to balance a heavier friend?",
      "A lever is a stiff bar that turns about a fixed point called a pivot.",
      "Push farther from the pivot than the load and you can lift it with less force. Your end moves farther than the load.",
      "For an ideal lever in balance, force × perpendicular distance from the pivot is equal on both sides.",
      "With a load 1 m from the pivot and a downward push 2 m away on the opposite side, half the load’s weight balances it on a light horizontal bar.",
      "The load stays in place. Where can you push down with less force?",
      ["Farther from the pivot", "Closer to the pivot", "On the pivot"],
      "A longer effort arm gives the same turning effect with a smaller force. The trade-off is a longer push.",
    ],
    hi: [
      "झूले के एक तरफ़ भारी साथी बैठा है। संतुलन बनाने के लिए तुम कहाँ बैठोगे?",
      "उत्तोलक या लीवर एक कड़ी छड़ है जो एक स्थिर बिंदु के चारों ओर घूमती है। इस बिंदु को आलम्ब कहते हैं।",
      "अगर तुम आलम्ब से भार की तुलना में ज़्यादा दूर बल लगाओ तो कम बल से भार उठा सकते हो। तुम्हारा सिरा ज़्यादा दूरी तय करता है।",
      "संतुलन में आदर्श उत्तोलक के दोनों ओर बल और आलम्ब से बल की रेखा की लम्बवत दूरी का गुणनफल समान होता है।",
      "एक हल्की क्षैतिज छड़ पर भार आलम्ब से 1 मीटर दूर है। दूसरी तरफ़ 2 मीटर दूर नीचे की ओर भार का आधा बल लगाने से संतुलन बनता है।",
      "भार अपनी जगह पर है। कम बल लगाने के लिए तुम कहाँ दबाओगे?",
      ["आलम्ब से ज़्यादा दूर", "आलम्ब के पास", "ठीक आलम्ब पर"],
      "आलम्ब से दूर कम बल लगाकर भी उतना ही घुमाव पैदा कर सकते हैं। इसके बदले हाथ ज़्यादा दूरी तय करता है।",
    ],
  },
  {
    id: "gravity",
    matches:
      /(?:what is|explain|how does).*(?:gravity|gravitation)|why.*(?:fall down|objects fall)|गुरुत्वाकर्षण|चीज़ें नीचे क्यों/iu,
    en: [
      "Picture a ball after it leaves your hand. What brings it back?",
      "Earth pulls objects towards its centre. This pull is gravity. That is why a dropped ball falls.",
      "Every object with mass attracts other objects. Earth's mass is so large that we easily notice its pull.",
      "For two point masses the force is F = Gm₁m₂/r². Double the distance between their centres and the force becomes one quarter as strong.",
      "The Moon is moving sideways while gravity pulls it towards Earth. Together these motions make its path curve around Earth.",
      "Which force pulls a falling apple towards Earth?",
      ["Gravity", "Friction", "Magnetism"],
      "Gravity attracts the apple towards Earth. Air resistance opposes its fall.",
    ],
    hi: [
      "हाथ से उछाली हुई गेंद को क्या वापस लाता है?",
      "पृथ्वी चीज़ों को अपने केंद्र की ओर खींचती है। यही खिंचाव गुरुत्वाकर्षण है। इसलिए गेंद नीचे गिरती है।",
      "द्रव्यमान वाली हर वस्तु दूसरी वस्तुओं को खींचती है। पृथ्वी का द्रव्यमान बहुत बड़ा है इसलिए उसका खिंचाव हमें आसानी से महसूस होता है।",
      "दो बिंदु द्रव्यमानों के बीच बल F = Gm₁m₂/r² है। दूरी दोगुनी करने पर बल एक चौथाई रह जाता है।",
      "चाँद आगे बढ़ता है और पृथ्वी उसे अपनी ओर खींचती है। इन दोनों के कारण उसका रास्ता पृथ्वी के चारों ओर मुड़ता है।",
      "गिरते हुए सेब को पृथ्वी की ओर कौन खींचता है?",
      ["गुरुत्वाकर्षण", "घर्षण", "चुंबकत्व"],
      "गुरुत्वाकर्षण सेब को पृथ्वी की ओर खींचता है। हवा का प्रतिरोध गिरने का विरोध करता है।",
    ],
  },
  {
    id: "rotation",
    matches:
      /(?:day and night|night and day|why.*night.*dark)|दिन और रात|दिन रात कैसे/iu,
    en: [
      "If you turn your back to a lamp, which side of you is in shadow?",
      "Earth spins. When our part faces the Sun we have day. When it turns away we have night.",
      "One full cycle of sunlight and darkness lasts about 24 hours. Different places face the Sun at different times.",
      "Relative to distant stars Earth rotates once in about 23 hours and 56 minutes. Its motion around the Sun adds about four minutes to the average solar day.",
      "Mark a dot on a ball and turn the ball beside a lamp. The dot moves into light and then into shadow.",
      "What causes the daily cycle of light and darkness?",
      ["Earth spinning", "Clouds moving", "The Moon shrinking"],
      "As Earth rotates, each place changes its direction relative to the Sun.",
    ],
    hi: [
      "लैंप की ओर पीठ करके खड़े हो तो कौन सा हिस्सा अँधेरे में है?",
      "पृथ्वी घूमती है। जब हमारा हिस्सा सूर्य के सामने होता है तो दिन होता है। जब वह दूसरी ओर घूम जाता है तो रात होती है।",
      "दिन और रात का एक चक्र करीब 24 घंटे का होता है। अलग-अलग जगहें अलग समय पर सूर्य की ओर होती हैं।",
      "दूर के तारों के सापेक्ष पृथ्वी करीब 23 घंटे 56 मिनट में घूमती है। सूर्य की परिक्रमा के कारण औसत सौर दिन करीब चार मिनट लंबा होता है।",
      "गेंद पर बिंदी लगाकर उसे लैंप के पास घुमाओ। बिंदी कभी उजाले में तो कभी छाया में आएगी।",
      "दिन और रात किस कारण होते हैं?",
      ["पृथ्वी का घूमना", "बादलों का चलना", "चाँद का सिकुड़ना"],
      "पृथ्वी के घूमने से हर जगह की दिशा सूर्य की तुलना में बदलती रहती है।",
    ],
  },
  {
    id: "algorithm",
    matches:
      /(?:what is|explain|meaning of).*(?:algorithm)\s*[?.! ]*$|एल्गोरि(?:दम|थ्म).*क्या/iu,
    en: [
      "Think of the steps for packing a school bag.",
      "An algorithm is a clear set of steps for getting something done. Each step tells you what to do next.",
      "Good algorithms work for different inputs and come to an end. You can test them with small examples.",
      "To find the largest of n numbers in a nonempty list, keep the largest seen so far. This takes n − 1 comparisons and constant extra space.",
      "Start with 4. Compare it with 9 and keep 9. Compare 9 with 6 and keep 9 again. The largest of 4, 9 and 6 is 9.",
      "Which value is kept after comparing 5, 8 and 3 to find the largest?",
      ["8", "3", "5"],
      "8 is larger than both 5 and 3, so the last comparison does not change the answer.",
    ],
    hi: [
      "स्कूल का बस्ता जमाने के लिए कौन-कौन से काम क्रम से करते हो?",
      "एल्गोरिदम किसी काम को पूरा करने के साफ़ और क्रमबद्ध कदम हैं। हर कदम बताता है कि आगे क्या करना है।",
      "अच्छा एल्गोरिदम अलग-अलग इनपुट पर काम करता है और खत्म होता है। छोटे उदाहरणों से उसकी जाँच कर सकते हैं।",
      "n संख्याओं की गैर-खाली सूची में सबसे बड़ी संख्या खोजने के लिए अब तक की सबसे बड़ी संख्या रखो। इसमें n − 1 तुलनाएँ और नियत अतिरिक्त स्थान लगता है।",
      "4 से शुरू करो। 9 से तुलना करके 9 रखो। फिर 6 से तुलना करो और 9 ही रखो। 4, 9 और 6 में सबसे बड़ा 9 है।",
      "5, 8 और 3 की तुलना करके सबसे बड़ा मान कौन सा मिलेगा?",
      ["8", "3", "5"],
      "8 दोनों संख्याओं से बड़ा है, इसलिए आखिरी तुलना से जवाब नहीं बदलता।",
    ],
  },
  {
    id: "sky",
    matches:
      /\b(?:blue sky|sky.*blue|sky.*colour|sky.*color|rayleigh scattering)\b|आसमान.*नील|आकाश.*नील|नीला आकाश|नीला आसमान/iu,
    en: [
      "Sunlight looks white. What colours can you see in a rainbow?",
      "Sunlight contains many colours. Tiny bits of air scatter blue light in every direction. Some reaches your eyes even when you look away from the Sun.",
      "Air molecules scatter short waves of blue light much more than longer waves of red light.",
      "For particles much smaller than a wavelength, scattering strength varies approximately as 1/λ⁴. Our eyes are less sensitive to violet than to blue.",
      "At sunset, light travels through more air. Much of the blue scatters away from the direct path, leaving more orange and red.",
      "What scatters sunlight to make our sky blue?",
      ["Air molecules", "Blue paint in space", "The ocean alone"],
      "Air scatters blue light even above a desert, far from any ocean.",
    ],
    hi: [
      "धूप सफ़ेद लगती है। इंद्रधनुष में कितने रंग दिखाई देते हैं?",
      "धूप में कई रंग होते हैं। हवा के छोटे कण नीली रोशनी को चारों ओर बिखेरते हैं। इसी रोशनी से हमें आकाश नीला दिखता है।",
      "नीली रोशनी की तरंगें लाल रोशनी से छोटी होती हैं। हवा के अणु इन्हें ज़्यादा बिखेरते हैं।",
      "तरंगदैर्ध्य से बहुत छोटे कणों में प्रकीर्णन की तीव्रता लगभग 1/λ⁴ के अनुपात में होती है। हमारी आँखें बैंगनी से अधिक नीले रंग के प्रति संवेदनशील हैं।",
      "सूर्यास्त पर प्रकाश को हवा में लंबा रास्ता तय करना पड़ता है। नीली रोशनी रास्ते से बिखर जाती है और लाल व नारंगी रंग अधिक दिखते हैं।",
      "नीली रोशनी को कौन बिखेरता है?",
      ["हवा के अणु", "अंतरिक्ष में नीला रंग", "केवल समुद्र"],
      "रेगिस्तान में समुद्र नहीं है, फिर भी हवा नीला प्रकाश बिखेरती है।",
    ],
  },
  {
    id: "plants",
    matches:
      /photosynth|plants?.*(?:make|prepare|produce|cook).*(?:food|sugar)|प्रकाश संश्लेषण|प्रकाश-संश्लेषण|पौध.*(?:भोजन|खाना).*बना/iu,
    en: [
      "Think of a green leaf as a tiny kitchen. Where does it get energy?",
      "Green leaves use sunlight to turn water and a gas from the air into sugar. The plant uses this sugar for energy and growth.",
      "The gas is carbon dioxide. Chlorophyll captures light energy, and the plant releases oxygen. This process is photosynthesis.",
      "In chloroplasts, light reactions generate ATP and NADPH. The Calvin cycle uses them to fix carbon dioxide into molecules that can form sugars.",
      "A seedling can start in darkness using stored food. Once that food runs out, its leaves need light to make more.",
      "Which gas supplies the carbon in a plant’s sugar?",
      ["Carbon dioxide", "Oxygen", "Nitrogen"],
      "Carbon dioxide enters through tiny pores in leaves and supplies carbon for sugars.",
    ],
    hi: [
      "हरी पत्ती को एक छोटी रसोई मानो। उसे ऊर्जा कहाँ से मिलती है?",
      "हरी पत्तियाँ धूप की मदद से पानी और हवा की एक गैस से शर्करा बनाती हैं। इससे पौधे को बढ़ने और ऊर्जा पाने में मदद मिलती है।",
      "यह गैस कार्बन डाइऑक्साइड है। क्लोरोफिल प्रकाश की ऊर्जा लेता है और पौधा ऑक्सीजन छोड़ता है। इसे प्रकाश संश्लेषण कहते हैं।",
      "हरितलवक में प्रकाश अभिक्रियाओं से ATP और NADPH बनते हैं। कैल्विन चक्र इनकी मदद से कार्बन डाइऑक्साइड को शर्करा बनाने वाले अणुओं में बदलता है।",
      "बीज अँधेरे में भी अपने जमा भोजन से अंकुरित हो सकता है। फिर नया भोजन बनाने के लिए पत्तियों को प्रकाश चाहिए।",
      "पौधे की शर्करा में कार्बन किस गैस से आता है?",
      ["कार्बन डाइऑक्साइड", "ऑक्सीजन", "नाइट्रोजन"],
      "पत्तियों के छोटे छिद्रों से कार्बन डाइऑक्साइड अंदर आती है और शर्करा के लिए कार्बन देती है।",
    ],
  },
  {
    id: "moon",
    matches:
      /(?:moon|lunar).*(?:shape|phase|crescent|change)|phases? of the moon|चाँ?द.*(?:आकार|बदल|कला)|चंद्रमा.*(?:कला|आकार|बदल)/iu,
    en: [
      "Imagine a lamp shining on one side of a ball. Walk around it.",
      "The Moon stays round. The Sun lights one half of it. As the Moon moves around Earth, we see different amounts of the bright half.",
      "These views are called phases. Earth's shadow covers the Moon only during a lunar eclipse.",
      "A cycle of phases takes about 29.5 days, longer than one orbit relative to the stars because Earth is also moving around the Sun.",
      "Hold a ball beside a lamp and look from different places. You can see a crescent or half a circle without changing the ball.",
      "At a full moon, what faces Earth?",
      ["Almost all of the sunlit half", "Only the dark half", "A larger Moon"],
      "We see the lit face almost straight on. The Moon itself stays the same size.",
    ],
    hi: [
      "एक गेंद पर एक तरफ़ से रोशनी डालो। अलग-अलग तरफ़ से वह कैसी दिखेगी?",
      "चाँद गोल ही रहता है। सूर्य उसके आधे भाग को रोशन करता है। चाँद पृथ्वी का चक्कर लगाता है, इसलिए हमें उस उजले भाग का अलग-अलग हिस्सा दिखता है।",
      "इन रूपों को चंद्र कलाएँ कहते हैं। पृथ्वी की छाया चाँद पर केवल चंद्र ग्रहण के समय पड़ती है।",
      "कलाओं का एक चक्र लगभग 29.5 दिन लेता है। तारों के सापेक्ष एक परिक्रमा से यह लंबा है क्योंकि पृथ्वी भी सूर्य की परिक्रमा करती है।",
      "लैंप के पास गेंद रखकर उसे कई तरफ़ से देखो। गेंद बदले बिना कभी आधा गोला और कभी पतली चाप दिखेगी।",
      "पूर्णिमा पर पृथ्वी से क्या दिखता है?",
      ["लगभग पूरा रोशन भाग", "सिर्फ़ अँधेरा भाग", "पहले से बड़ा चाँद"],
      "रोशन भाग लगभग पूरा हमारी तरफ़ होता है। चाँद का आकार वही रहता है।",
    ],
  },
  {
    id: "thunder",
    matches:
      /thunder.*lightning|lightning.*thunder|speed of (?:light.*sound|sound.*light)|बिजली.*(?:गरज|आवाज़)|गरज.*बिजली/iu,
    en: [
      "Which travels faster, a flash or a sound?",
      "A lightning flash and thunder start almost together. Light travels much faster than sound, so the flash reaches you first.",
      "Lightning heats air suddenly. The rapidly expanding air makes the sound wave we call thunder.",
      "Sound travels at about 343 m/s in air near 20 °C. Light travels at about 300 million m/s. For short distances the light travel time is negligible.",
      "A 3-second delay corresponds to about 3 × 343 metres, roughly 1 kilometre.",
      "At twice the distance, how does the delay change?",
      ["It roughly doubles", "It halves", "It stays the same"],
      "At the same speed, sound takes twice as long to travel twice as far.",
    ],
    hi: [
      "रोशनी और आवाज़ में से कौन तेज़ चलती है?",
      "बिजली की चमक और गरज लगभग एक साथ शुरू होती हैं। रोशनी आवाज़ से बहुत तेज़ चलती है, इसलिए चमक पहले दिखती है।",
      "बिजली हवा को अचानक गर्म करती है। तेज़ी से फैलती हवा ध्वनि तरंग पैदा करती है जिसे हम गरज कहते हैं।",
      "लगभग 20 °C पर हवा में ध्वनि की चाल करीब 343 मीटर प्रति सेकंड है। प्रकाश लगभग 30 करोड़ मीटर प्रति सेकंड चलता है।",
      "3 सेकंड का अंतर लगभग 3 × 343 मीटर, यानी करीब एक किलोमीटर की दूरी बताता है।",
      "दूरी दोगुनी हो जाए तो समय का अंतर कैसा होगा?",
      ["लगभग दोगुना", "आधा", "उतना ही"],
      "समान चाल पर दोगुनी दूरी तय करने में आवाज़ को दोगुना समय लगता है।",
    ],
  },
  {
    id: "seasons",
    matches:
      /(?:why|cause|explain|how).*(?:seasons|winter and summer)|ऋतु.*(?:बदल|क्यों)|मौसम.*क्यों बदलते/iu,
    en: [
      "Compare the length of a summer day with a winter day.",
      "Earth is tilted as it goes around the Sun. When our half leans toward the Sun, we get longer days and more direct sunlight. That makes it warmer.",
      "Six months later our half leans away. The opposite half has summer while we have winter.",
      "The axis is tilted about 23.5° from the perpendicular to the orbital plane. The angle of incoming sunlight changes the energy received per unit area.",
      "Tilt a torch above a table. The patch spreads out, so the same light covers more space.",
      "When India has summer, which season does Australia have?",
      ["Winter", "Summer", "The same everywhere"],
      "India and Australia are in opposite hemispheres. Their seasons follow opposite patterns.",
    ],
    hi: [
      "गर्मी और सर्दी में दिन की लंबाई की तुलना करो।",
      "पृथ्वी सूर्य के चारों ओर घूमते समय झुकी रहती है। जब हमारा आधा हिस्सा सूर्य की ओर झुकता है, तो दिन लंबे होते हैं और धूप सीधी पड़ती है। इससे गर्मी बढ़ती है।",
      "छह महीने बाद हमारा हिस्सा सूर्य से दूर झुका होता है। तब दूसरे गोलार्ध में गर्मी होती है और हमारे यहाँ सर्दी।",
      "पृथ्वी का अक्ष कक्षा के तल पर खींचे लंब से करीब 23.5° झुका है। किरणों का कोण बदलने से प्रति इकाई क्षेत्र मिलने वाली ऊर्जा बदलती है।",
      "मेज़ पर टॉर्च तिरछी करो। रोशनी का धब्बा फैलता है और उतनी ही रोशनी अधिक क्षेत्र में बँट जाती है।",
      "भारत में गर्मी हो तो ऑस्ट्रेलिया में कौन सी ऋतु होती है?",
      ["सर्दी", "गर्मी", "हर जगह एक ही ऋतु"],
      "दोनों अलग गोलार्धों में हैं, इसलिए वहाँ ऋतुओं का क्रम उल्टा होता है।",
    ],
  },
  {
    id: "noun",
    matches: /\bnouns?\b|संज्ञा/iu,
    en: [
      "What words name the things around you?",
      "A noun names a person, place, thing or idea. Teacher, park, book and joy are all nouns.",
      "A common noun names a kind of thing, like a city. A proper noun names one particular thing, like Kolkata.",
      "A noun can head a noun phrase and act as a subject or object. In ‘The little bird found a seed’, bird and seed are the heads of two noun phrases.",
      "In ‘Riya reads a book’, Riya is a person and book is a thing. Both are nouns.",
      "Which word is a noun in ‘Birds fly high’?",
      ["Birds", "fly", "high"],
      "Birds names the creatures. Fly tells us what they do.",
    ],
    hi: [
      "आसपास की चीज़ों के नाम कौन से शब्द बताते हैं?",
      "किसी व्यक्ति, स्थान, वस्तु या भाव के नाम को संज्ञा कहते हैं। शिक्षक, बगीचा, किताब और खुशी संज्ञाएँ हैं।",
      "शहर एक जातिवाचक संज्ञा है। कोलकाता किसी ख़ास शहर का नाम है, इसलिए वह व्यक्तिवाचक संज्ञा है।",
      "संज्ञा वाक्य में कर्ता या कर्म का काम कर सकती है। ‘छोटी चिड़िया ने दाना चुगा’ में चिड़िया कर्ता है और दाना कर्म है।",
      "‘रिया किताब पढ़ती है’ में रिया एक व्यक्ति और किताब एक वस्तु का नाम है। दोनों संज्ञाएँ हैं।",
      "‘पक्षी ऊँचा उड़ते हैं’ में संज्ञा कौन सी है?",
      ["पक्षी", "उड़ते", "ऊँचा"],
      "पक्षी जीव का नाम है। उड़ते शब्द बताता है कि वे क्या करते हैं।",
    ],
  },
  {
    id: "solar",
    matches: /solar (?:cell|panel)|photovoltaic|सौर (?:सेल|पैनल)/iu,
    en: [
      "What supplies energy to a calculator with a small dark panel?",
      "A solar cell uses light to make electricity. Light gives tiny charged particles inside the cell energy to move.",
      "The cell usually contains silicon. A built-in electric field separates charges. A connected circuit lets current flow.",
      "A photon with enough energy can create an electron–hole pair in the semiconductor. The junction separates the carriers, creating a potential difference across the contacts.",
      "A solar calculator can slow down when its panel is shaded because fewer photons reach the cell.",
      "What provides energy to a solar cell?",
      ["Light", "The connecting wire", "The glass cover"],
      "Absorbed light supplies the energy. The wire gives current a path.",
    ],
    hi: [
      "छोटे काले पैनल वाले कैलकुलेटर को ऊर्जा कहाँ से मिलती है?",
      "सौर सेल रोशनी से बिजली बनाता है। रोशनी सेल में मौजूद छोटे आवेशित कणों को चलने की ऊर्जा देती है।",
      "सेल अक्सर सिलिकॉन से बना होता है। अंदर का विद्युत क्षेत्र आवेशों को अलग करता है। परिपथ जुड़ने पर धारा बहती है।",
      "पर्याप्त ऊर्जा वाला फोटॉन अर्धचालक में इलेक्ट्रॉन और होल का युग्म बना सकता है। संधि इन्हें अलग करती है जिससे सिरों के बीच विभवांतर बनता है।",
      "सौर कैलकुलेटर के पैनल पर छाया पड़ने से कम फोटॉन पहुँचते हैं, इसलिए मिलने वाली ऊर्जा घट सकती है।",
      "सौर सेल को ऊर्जा किससे मिलती है?",
      ["प्रकाश से", "तार से", "काँच के आवरण से"],
      "ऊर्जा अवशोषित प्रकाश से मिलती है। तार धारा को रास्ता देता है।",
    ],
  },
  {
    id: "derivative",
    matches:
      /(?:what|explain|meaning|concept|understand).*(?:derivatives?|differentiation)\s*(?:mean|in (?:maths?|calculus))?[?!. ]*$|अवकलज.*(?:अर्थ|क्या|समझ)|अवकलन क्या/iu,
    en: [
      "A speedometer shows how fast you are going now. How is that different from the speed for a whole trip?",
      "A derivative tells you how fast something is changing at one moment. Think about the speed of a bicycle right now.",
      "On a graph, the derivative is the slope of the tangent at a point. A horizontal tangent has slope zero.",
      "For f(x) = x², the average slope over a step h is ((x+h)² − x²)/h = 2x+h for h ≠ 0. Taking the limit as h approaches zero gives f′(x) = 2x.",
      "If distance in metres is t² after t seconds, speed is 2t metres per second. At t = 3 it is 6 m/s.",
      "With distance t², what is the speed at t = 4 seconds?",
      ["8 m/s", "16 m/s", "4 m/s"],
      "Speed is 2t, so 2 × 4 = 8 m/s. The distance at that time is 16 metres.",
    ],
    hi: [
      "गति मीटर अभी की चाल दिखाता है। यह पूरी यात्रा की औसत चाल से कैसे अलग है?",
      "अवकलज किसी क्षण बदलाव की दर बताता है। जैसे साइकिल इस समय कितनी तेज़ चल रही है।",
      "ग्राफ़ पर किसी बिंदु पर स्पर्शरेखा की ढाल अवकलज बताती है। क्षैतिज स्पर्शरेखा की ढाल शून्य होती है।",
      "f(x) = x² के लिए h ≠ 0 पर औसत ढाल ((x+h)² − x²)/h = 2x+h है। h को शून्य की ओर ले जाने पर f′(x) = 2x मिलता है।",
      "यदि t सेकंड में दूरी t² मीटर है तो चाल 2t मीटर प्रति सेकंड है। t = 3 पर चाल 6 मीटर प्रति सेकंड है।",
      "दूरी t² है। t = 4 सेकंड पर चाल कितनी है?",
      ["8 मीटर प्रति सेकंड", "16 मीटर प्रति सेकंड", "4 मीटर प्रति सेकंड"],
      "चाल 2t है। इसलिए 2 × 4 = 8 मीटर प्रति सेकंड। उस समय दूरी 16 मीटर है।",
    ],
  },
  {
    id: "inflation",
    matches: /\binflation\b|महँगाई|महंगाई|मुद्रास्फीति/iu,
    en: [
      "If you have ₹20 and pencils cost more than last year, can you buy as many?",
      "Inflation means prices in general go up over time. The same money then buys fewer things.",
      "A rise in the price of just one book does not prove inflation. We compare the cost of a basket of goods and services over time.",
      "The percentage change in a price index is (new index − old index) ÷ old index × 100. If income stays fixed as prices rise, purchasing power falls.",
      "If the same basket costs ₹100 last year and ₹110 now, the increase is ₹10 on ₹100, or 10%.",
      "A basket goes from ₹200 to ₹210. What is the increase in percent?",
      ["5%", "10%", "50%"],
      "The increase is ₹10. Divide by the original ₹200 and multiply by 100 to get 5%.",
    ],
    hi: [
      "तुम्हारे पास ₹20 हैं। पेंसिल महँगी हो जाए तो क्या उतनी ही पेंसिलें खरीद पाओगे?",
      "जब समय के साथ आम तौर पर चीज़ों की कीमतें बढ़ती हैं तो इसे महँगाई कहते हैं। उतने ही पैसों में अब कम सामान आता है।",
      "सिर्फ़ एक किताब की कीमत बढ़ने से महँगाई तय नहीं होती। कई वस्तुओं और सेवाओं की कुल कीमत की तुलना की जाती है।",
      "मूल्य सूचकांक में प्रतिशत बदलाव = (नया सूचकांक − पुराना सूचकांक) ÷ पुराना सूचकांक × 100। आय स्थिर रहने पर कीमतें बढ़ने से क्रय शक्ति घटती है।",
      "पिछले साल जो सामान ₹100 का था, वही अब ₹110 का है। यानी ₹100 पर ₹10 या 10% की वृद्धि।",
      "सामान ₹200 से ₹210 का हुआ। प्रतिशत वृद्धि कितनी है?",
      ["5%", "10%", "50%"],
      "अंतर ₹10 है। इसे मूल कीमत ₹200 से भाग देकर 100 से गुणा करने पर 5% मिलता है।",
    ],
  },
  {
    id: "fraction",
    matches:
      /(?:what|explain|understand).*(?:fraction|fractions)\s*[?!. ]*$|भिन्न (?:क्या|समझ)/iu,
    en: [
      "Imagine sharing one roti equally among four friends.",
      "A fraction tells us how many equal parts we have. In 3/4 the whole has four equal parts and we have three.",
      "The top number is the numerator and the bottom number is the denominator. The denominator cannot be zero.",
      "Multiplying both numbers by the same nonzero integer leaves the value unchanged. This lets us compare fractions using a common denominator.",
      "Cut each of two equal halves in half again. One half now covers two quarters. So 1/2 = 2/4.",
      "Which is the same as 3/4?",
      ["6/8", "3/8", "4/3"],
      "Double both numbers, so each quarter becomes two eighths.",
    ],
    hi: [
      "सोचो एक रोटी चार दोस्तों में बराबर बाँटनी है।",
      "भिन्न बताती है कि बराबर हिस्सों में से कितने हिस्से हमारे पास हैं। 3/4 में चार बराबर हिस्सों में से तीन हमारे पास हैं।",
      "ऊपर की संख्या अंश और नीचे की संख्या हर है। हर शून्य नहीं हो सकता।",
      "अंश और हर दोनों को एक ही शून्येतर पूर्णांक से गुणा करने पर मान नहीं बदलता। इससे समान हर बनाकर तुलना कर सकते हैं।",
      "रोटी के दोनों आधे हिस्सों को फिर आधा करो। अब एक आधा हिस्सा दो चौथाई के बराबर है। इसलिए 1/2 = 2/4।",
      "3/4 के बराबर कौन सी भिन्न है?",
      ["6/8", "3/8", "4/3"],
      "दोनों संख्याओं को दोगुना करो। अब हर चौथाई के दो आठवें हिस्से हैं।",
    ],
  },
  {
    id: "water",
    matches:
      /(?:water cycle|evaporation|how.*rain form|why does it rain)|जल चक्र|बारिश कैसे|वाष्पीकरण/iu,
    en: [
      "Where does a puddle go on a sunny day?",
      "Water goes into the air as invisible vapour. As the air cools, tiny drops form clouds. Drops can grow and fall as rain.",
      "These changes are called evaporation, condensation and precipitation. Water flows back to rivers and oceans or soaks into soil.",
      "Evaporation absorbs heat. Condensation releases heat into the surrounding air, helping drive the motion of air in weather systems.",
      "Water drops on the outside of a cold glass come from water vapour in the room cooling down.",
      "What turns water vapour into liquid drops?",
      ["Condensation", "Evaporation", "Melting"],
      "Condensation changes a gas into a liquid. Evaporation does the reverse.",
    ],
    hi: [
      "धूप में सड़क पर जमा पानी कहाँ जाता है?",
      "पानी अदृश्य भाप बनकर हवा में जाता है। हवा ठंडी होती है तो छोटी बूँदें मिलकर बादल बनाती हैं। बड़ी बूँदें बारिश बनकर गिरती हैं।",
      "इन बदलावों को वाष्पीकरण, संघनन और वर्षण कहते हैं। पानी मिट्टी में समाता है या नदियों से समुद्र तक पहुँचता है।",
      "वाष्पीकरण में ऊष्मा अवशोषित होती है। संघनन से आसपास की हवा में ऊष्मा निकलती है जिससे हवा की गति प्रभावित होती है।",
      "ठंडे गिलास के बाहर दिखाई देने वाली बूँदें कमरे की हवा में मौजूद जलवाष्प के ठंडा होने से बनती हैं।",
      "जलवाष्प किस प्रक्रिया से पानी की बूँदें बनती है?",
      ["संघनन", "वाष्पीकरण", "पिघलना"],
      "संघनन में गैस द्रव बनती है। वाष्पीकरण में इसका उल्टा होता है।",
    ],
  },
];

export function rotate(lesson: Lesson, seed: number): Lesson {
  const offset = Math.abs(seed) % 3;
  const choices = [
    ...lesson.choices.slice(offset),
    ...lesson.choices.slice(0, offset),
  ];
  return { ...lesson, choices, correct: (lesson.correct + 3 - offset) % 3 };
}

export function lookup(q: Question): Lesson | undefined {
  const normalized = q.question.trim().replace(/\s+/g, " ");
  const matching = topics.filter(({ matches }) => matches.test(normalized));
  if (matching.length !== 1 || normalized.length > 120) return;
  return libraryLesson(q, matching[0].id);
}

export function libraryLesson(q: Question, id: string): Lesson | undefined {
  const topic = topics.find((item) => item.id === id);
  if (!topic) return;
  const [hint, simple, middle, advanced, example, check, choices, reason] =
    topic[q.lang];
  const band = level(q.grade);
  const explanation = [
    simple,
    band >= 1 ? middle : "",
    band >= 3 ? advanced : "",
  ]
    .filter(Boolean)
    .join(" ");
  return rotate(
    {
      skill: id,
      hint,
      explanation,
      example,
      check,
      choices,
      correct: 0,
      reason,
    },
    q.question.trim().length + q.grade,
  );
}
