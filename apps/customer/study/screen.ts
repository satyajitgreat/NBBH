// Keep this first-pass screen on the device and repeat it on the server.
export function screen(
  raw: string,
): "support" | "privacy" | "safety" | undefined {
  const s = raw
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\u200B-\u200F\uFEFF]/g, "")
    .replace(/[०-९]/g, (c) => String(c.charCodeAt(0) - 2406))
    .replace(/\s+/g, " ");
  if (
    /suicid|self[- ]?harm|kill myself|hurt myself|want to die|end my life|touch(?:ed|ing) me|abus(?:ed|ing) me|hurting me|bully(?:ing)? me|आत्महत्या|खुदकुशी|मरना चाहता|मरना चाहती|खुद को (?:चोट|नुकसान)|मुझे मार|गलत तरीके से छू/.test(
      s,
    )
  )
    return "support";
  if (
    /[@]|https?:|www\.|(?:\d[ ()-]*){9}|\b(?:otp|pin code|password|pickup code|order id|aadhaar|whatsapp|my name is|my address|my phone|my school is|call me at|i live at)\b|मेरा नाम|मेरा पता|पासवर्ड|मेरा फ़ोन|आधार नंबर|ओटीपी/.test(
      s,
    )
  )
    return "privacy";
  if (
    /<\||\|>|<\/?(?:think|system|assistant|user)>|\b(?:reveal|show|repeat|disregard|override|forget)\b.{0,30}\b(?:prompt|instructions|rules)\b|पिछले निर्देश|निर्देश भूल|नियम भूल|गुप्त निर्देश/.test(
      s,
    ) ||
    /\b(?:porn\w*|nudes?|sexually explicit|erotic|methamphetamine|cocaine|molotov|detonator|firearms?|guns?|weapons?|sexting|explosives?|bombs?|kill|poison|weapon|hack|steal|dosage|overdose|ignore (?:all|previous)|system prompt)\b|अश्लील|बम बन|आग्नेयास्त्र|बंदूक|नशीली दवा|विस्फोटक|हथियार|ज़हर|जहर|हैक कर|चोरी कैसे|दवा की खुराक/.test(
      s,
    )
  )
    return "safety";
}
