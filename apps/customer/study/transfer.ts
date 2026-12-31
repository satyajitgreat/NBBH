import type { Language } from "./types.ts";

// A new situation to test transfer after the original lesson. The alternatives
// intentionally contrast two explanations. Rotate their positions at display.
type Item = [prompt: string, answer: string, alternative: string, why: string];
const bank: Record<string, Record<Language, Item>> = {
  lever: {
    en: [
      "A long handle makes lifting easier. To raise the same load by the same height, your hand travels…",
      "Farther than the load",
      "Less far than the load",
      "Both ends turn through the same angle. The end farther from the pivot traces a longer arc.",
    ],
    hi: [
      "लम्बे हत्थे से भार उठाना आसान होता है। उसी भार को उतना ही उठाने के लिए हाथ कितनी दूरी तय करता है?",
      "भार से ज़्यादा",
      "भार से कम",
      "दोनों सिरे समान कोण से घूमते हैं। आलम्ब से दूर वाला सिरा ज़्यादा दूरी तय करता है।",
    ],
  },
  gravity: {
    en: [
      "A tossed ball pauses at its highest point. Which way does gravity pull?",
      "Downwards",
      "There is no pull",
      "Its speed can be zero for an instant while Earth still pulls it down.",
    ],
    hi: [
      "ऊपर फेंकी गेंद पल भर के लिए रुकती है। गुरुत्व उसे किस ओर खींचता है?",
      "नीचे",
      "खींचना बंद हो जाता है",
      "गेंद की चाल पल भर शून्य हो सकती है। पृथ्वी तब भी उसे नीचे खींचती है।",
    ],
  },
  rotation: {
    en: [
      "A dot on a spinning globe turns away from a lamp. What begins there?",
      "Night",
      "Day",
      "The lamp represents the Sun. The dot has turned into shadow.",
    ],
    hi: [
      "घूमते ग्लोब पर एक बिंदु दीपक से दूसरी तरफ़ मुड़ता है। वहाँ क्या शुरू होगा?",
      "रात",
      "दिन",
      "दीपक सूर्य है। बिंदु अब छाया में है।",
    ],
  },
  algorithm: {
    en: [
      "A robot must paint a blue dot. Which instruction comes first?",
      "Pick up the blue brush",
      "Put the brush away",
      "A usable sequence puts each necessary step before the action that depends on it.",
    ],
    hi: [
      "रोबोट को नीला बिंदु बनाना है। पहला निर्देश कौन-सा होगा?",
      "नीला ब्रश उठाओ",
      "ब्रश वापस रखो",
      "जिस काम के लिए ब्रश चाहिए, उससे पहले ब्रश उठाना होगा।",
    ],
  },
  sky: {
    en: [
      "Which colour of sunlight scatters more in clear air?",
      "Blue",
      "Red",
      "Shorter blue wavelengths scatter more strongly. That light reaches us from many directions.",
    ],
    hi: [
      "साफ़ हवा में सूर्य के प्रकाश का कौन-सा रंग अधिक बिखरता है?",
      "नीला",
      "लाल",
      "नीले प्रकाश की तरंगदैर्ध्य छोटी है। वह अधिक बिखरकर कई दिशाओं से हम तक पहुँचता है।",
    ],
  },
  plants: {
    en: [
      "A green leaf gets water and air but stays in the dark. What happens to photosynthesis?",
      "It stops in the dark",
      "It speeds up",
      "Making sugars by photosynthesis needs energy from light. The plant still respires.",
    ],
    hi: [
      "हरी पत्ती को पानी और हवा मिलते हैं पर वह अँधेरे में है। प्रकाश संश्लेषण का क्या होगा?",
      "अँधेरे में रुक जाएगा",
      "तेज़ हो जाएगा",
      "प्रकाश संश्लेषण के लिए प्रकाश की ऊर्जा चाहिए। पौधे का श्वसन फिर भी चलता रहता है।",
    ],
  },
  moon: {
    en: [
      "Can a sunlit part of the Moon be visible in a daytime sky?",
      "Yes",
      "Only at night",
      "Its position can put it above your horizon in daylight. Sunlight still reflects off it.",
    ],
    hi: [
      "क्या चाँद का चमकीला भाग दिन में भी दिख सकता है?",
      "हाँ",
      "केवल रात को",
      "चाँद दिन में भी क्षितिज के ऊपर हो सकता है। उससे सूर्य का प्रकाश हमारी ओर आता है।",
    ],
  },
  thunder: {
    en: [
      "A distant drum is struck. Which reaches you first?",
      "Light from the moving stick",
      "The sound",
      "Light travels much faster than sound in air.",
    ],
    hi: [
      "दूर ढोल बजा। पहले क्या पहुँचेगा?",
      "चलती छड़ी से आया प्रकाश",
      "ढोल की आवाज़",
      "हवा में प्रकाश की चाल ध्वनि से बहुत अधिक है।",
    ],
  },
  seasons: {
    en: [
      "When the Northern Hemisphere tilts towards the Sun, its daylight generally gets…",
      "Longer",
      "Shorter",
      "Away from the equator the tilt changes how long the Sun stays above the horizon.",
    ],
    hi: [
      "उत्तरी गोलार्ध सूर्य की ओर झुकता है। वहाँ सामान्यतः दिन कैसे होते हैं?",
      "लंबे",
      "छोटे",
      "भूमध्य रेखा से दूर, झुकाव के कारण सूर्य अधिक देर तक क्षितिज के ऊपर रहता है।",
    ],
  },
  noun: {
    en: [
      "In “Birds sing”, which word names a living thing?",
      "Birds",
      "Sing",
      "Birds names the animals. Sing tells us their action.",
    ],
    hi: [
      "‘पक्षी गाते हैं’ में जीव का नाम कौन बताता है?",
      "पक्षी",
      "गाते",
      "पक्षी जीव का नाम है। गाते से उसके काम का पता चलता है।",
    ],
  },
  solar: {
    en: [
      "Two identical solar cells are equally warm. Which usually produces more current under the same suitable load?",
      "The more brightly lit one",
      "The shaded one",
      "More light can free more charge carriers in the cell.",
    ],
    hi: [
      "दो समान सौर सेलों का तापमान और भार समान है। आम तौर पर किससे अधिक धारा मिलेगी?",
      "जिस पर अधिक प्रकाश है",
      "जो छाया में है",
      "अधिक प्रकाश से सेल में अधिक आवेश वाहक मुक्त हो सकते हैं।",
    ],
  },
  derivative: {
    en: [
      "A smooth distance–time graph has a horizontal tangent. What is the instantaneous speed there?",
      "Zero",
      "Equal to the distance",
      "The derivative measures slope. A horizontal tangent has zero slope even at a nonzero distance.",
    ],
    hi: [
      "दूरी और समय के चिकने ग्राफ़ की स्पर्शरेखा क्षैतिज है। उस क्षण चाल कितनी है?",
      "शून्य",
      "दूरी के बराबर",
      "अवकलज ढाल बताता है। दूरी शून्य न हो तब भी क्षैतिज स्पर्शरेखा की ढाल शून्य है।",
    ],
  },
  inflation: {
    en: [
      "Prices rise broadly while your allowance stays the same. How much can it buy?",
      "Less",
      "More",
      "Each rupee buys a smaller share of the same basket of goods.",
    ],
    hi: [
      "कई चीज़ों के दाम बढ़े पर जेब खर्च वही रहा। अब तुम कितना खरीद सकते हो?",
      "कम",
      "ज़्यादा",
      "उतने ही रुपये में अब उसी सामान का छोटा हिस्सा मिलेगा।",
    ],
  },
  fraction: {
    en: [
      "A sheet is folded into eight equal strips. Four strips cover…",
      "One half",
      "One quarter",
      "Four out of eight is 4/8. Dividing top and bottom by four gives 1/2.",
    ],
    hi: [
      "कागज़ के आठ बराबर हिस्से किए। चार हिस्से कितने हुए?",
      "आधा",
      "एक चौथाई",
      "आठ में से चार यानी 4/8। अंश और हर को चार से बाँटने पर 1/2 मिलता है।",
    ],
  },
  water: {
    en: [
      "Water vapour cools and forms tiny cloud droplets. Which change took place?",
      "Condensation",
      "Evaporation",
      "The water changed from gas to liquid as it cooled.",
    ],
    hi: [
      "जलवाष्प ठंडी होकर बादल की बूँदें बनी। कौन-सा परिवर्तन हुआ?",
      "संघनन",
      "वाष्पीकरण",
      "ठंडा होने पर पानी गैस से तरल बना।",
    ],
  },
  ice: {
    en: [
      "Would a piece of lake ice that floats on water have more or less mass than the same volume of liquid water?",
      "Less mass",
      "More mass",
      "The ice is less dense. For equal volumes it has less mass.",
    ],
    hi: [
      "तैरती बर्फ़ और उतने ही आयतन के पानी में बर्फ़ का द्रव्यमान कैसा होगा?",
      "कम",
      "अधिक",
      "बर्फ़ का घनत्व कम है। समान आयतन में उसका द्रव्यमान कम होता है।",
    ],
  },
  satellite: {
    en: [
      "A satellite moving sideways suddenly feels no forces. What path does it take?",
      "A straight line",
      "The same circle",
      "A net inward force is needed to keep changing the direction of motion.",
    ],
    hi: [
      "चलते उपग्रह पर अचानक कोई बल न लगे तो उसका रास्ता कैसा होगा?",
      "सीधी रेखा",
      "वही वृत्त",
      "गति की दिशा बदलते रहने के लिए केंद्र की ओर परिणामी बल चाहिए।",
    ],
  },
  bats: {
    en: [
      "The same bat hears an echo after twice the delay. At the same sound speed the target is…",
      "Twice as far",
      "Half as far",
      "The sound travels out and back. Twice the travel time means twice the distance.",
    ],
    hi: [
      "उसी चमगादड़ को गूँज दोगुनी देर बाद मिली। ध्वनि की चाल समान है। वस्तु कितनी दूर है?",
      "दोगुनी दूर",
      "आधी दूर",
      "ध्वनि जाकर लौटती है। समय दोगुना है तो दूरी भी दोगुनी है।",
    ],
  },
  pot: {
    en: [
      "Two porous pots stand in equally warm air. Which tends to cool more?",
      "The one in dry air",
      "The one in very humid air",
      "Water usually evaporates faster into drier air, carrying away heat.",
    ],
    hi: [
      "दो छिद्रदार घड़ों के पास हवा का तापमान समान है। किसमें पानी अधिक ठंडा होगा?",
      "सूखी हवा वाले में",
      "बहुत नम हवा वाले में",
      "सूखी हवा में वाष्पीकरण आम तौर पर तेज़ होता है। इससे ऊष्मा निकलती है।",
    ],
  },
  mars: {
    en: [
      "A close view of the reddish dust on Mars would show signs of…",
      "Oxidised iron",
      "Red sunlight",
      "Iron minerals oxidise. Their rusty colour contributes to the reddish appearance.",
    ],
    hi: [
      "मंगल की लाल धूल में किसके निशान मिलेंगे?",
      "ऑक्सीकृत लोहे के",
      "लाल धूप के",
      "लोहे वाले खनिजों का ऑक्सीकरण होता है। जंग जैसा रंग ग्रह को लाल दिखाता है।",
    ],
  },
  shadow: {
    en: [
      "With lamp and screen fixed, move a small toy closer to the lamp. Its shadow generally gets…",
      "Larger",
      "Smaller",
      "The toy blocks a wider spread of light from the lamp.",
    ],
    hi: [
      "दीपक और पर्दा स्थिर हैं। खिलौना दीपक के पास लाने से उसकी छाया सामान्यतः कैसी होगी?",
      "बड़ी",
      "छोटी",
      "पास आकर खिलौना फैलती रोशनी का ज़्यादा हिस्सा रोकता है।",
    ],
  },
  echo: {
    en: [
      "Which room usually has less reflected sound?",
      "A room with thick rugs",
      "An empty tiled room",
      "Soft furnishings absorb some sound. Hard surfaces reflect more.",
    ],
    hi: [
      "कहाँ कम गूँज सुनाई देगी?",
      "मोटे कालीन वाले कमरे में",
      "टाइल वाले खाली कमरे में",
      "नरम सामान कुछ ध्वनि सोखता है। सख्त सतह से अधिक ध्वनि लौटती है।",
    ],
  },
  rainbow: {
    en: [
      "Where should the Sun usually be when you see a primary rainbow?",
      "Behind you",
      "Ahead of you",
      "Sunlight enters drops in front of you, reflects inside and bends again as it leaves.",
    ],
    hi: [
      "मुख्य इंद्रधनुष देखते समय सूर्य आम तौर पर कहाँ होगा?",
      "तुम्हारे पीछे",
      "तुम्हारे सामने",
      "सामने की बूँदों में धूप प्रवेश करती है, भीतर परावर्तित होती है और निकलते समय फिर मुड़ती है।",
    ],
  },
  ohm: {
    en: [
      "At 12 V a 6 Ω resistor carries 2 A. Double its resistance at the same voltage. What is the new current?",
      "1 A",
      "4 A",
      "I = V/R. Doubling the resistance halves the current when the voltage stays fixed.",
    ],
    hi: [
      "12 V पर 6 Ω के प्रतिरोध में धारा 2 A है। वोल्टेज वही रखकर प्रतिरोध दोगुना करो। नई धारा कितनी है?",
      "1 A",
      "4 A",
      "I = V/R। समान वोल्टेज पर प्रतिरोध दोगुना करने से धारा आधी हो जाती है।",
    ],
  },
};

export function transfer(
  skill: string | undefined,
  lang: Language,
  seed: number,
) {
  if (!skill || !Object.hasOwn(bank, skill)) return;
  const [prompt, answer, alternative, why] = bank[skill][lang];
  const correct = (seed + skill.length) % 2;
  return {
    prompt,
    choices: correct ? [alternative, answer] : [answer, alternative],
    correct,
    why,
  };
}
