const express = require('express');
const router = express.Router();
const localDb = require('../utils/localDb');

// Helper to query Google Gemini API via native fetch with full conversation history & memory
const callGeminiAPI = async (prompt, language, userApiKey = null, audioPayload = null, history = []) => {
  const apiKey = userApiKey || process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  if (!apiKey) return null;

  const targetLangName =
    language === 'hi' ? 'Hindi (हिंदी)' : language === 'mr' ? 'Marathi (मराठी)' : 'English';

  const systemInstructionText = `You are CivicConnect AI, an expert Civic Grievance Resolution & Government Welfare Assistant for Indian citizens.
Your job is to help citizens resolve real-world civic issues (road potholes, overflowing garbage dumps, contaminated water, power cuts, broken streetlights, illegal encroachment, pension delays, hospital cards, ration problems, or municipal delays).
Always answer in ${targetLangName} in a complete, comprehensive, and empathetic manner. NEVER cut off mid-sentence.
Always maintain context from earlier messages in this conversation.
When discussing civic issues, provide:
1. 🔍 Direct Problem Analysis & Context
2. 🏛️ Exact Responsible Authority (e.g. Municipal Corporation PWD, Jal Board, DISCOM, Gram Panchayat)
3. 📱 Official Escalation Portals & Apps (e.g. CPGRAMS pgportal.gov.in, Swachhata-MoHUA App, 311, State CM Helpline)
4. 📞 Direct Official Helplines (e.g. 1969 for Sanitation, 1912 for Electricity, 1916 for Water, 1950 for Pensions, 104 for Health)
5. 📝 Ready-to-use Formal Complaint Letter if the user asks to escalate or draft a complaint letter.`;

  // Build multi-turn conversational contents
  const contents = [];

  if (Array.isArray(history) && history.length > 0) {
    for (const turn of history.slice(-8)) {
      const role = turn.sender === 'user' || turn.role === 'user' ? 'user' : 'model';
      const turnText = turn.text || '';
      if (turnText && !turn.isError) {
        contents.push({ role, parts: [{ text: turnText }] });
      }
    }
  }

  // Add current turn
  const currentParts = [];
  if (audioPayload && audioPayload.data) {
    const cleanMime = (audioPayload.mimeType || 'audio/webm').split(';')[0];
    currentParts.push({
      inline_data: {
        mime_type: cleanMime,
        data: audioPayload.data,
      },
    });
    currentParts.push({
      text: prompt
        ? `${prompt}\n(The user also provided the attached voice audio in ${targetLangName}. Accurately transcribe their spoken words first, then give a complete civic resolution answer without truncation.)`
        : `The user spoke this voice audio in ${targetLangName}. Listen carefully, begin by stating "Heard: <transcribed text>", and then provide a complete, comprehensive civic resolution answer without truncation.`,
    });
  } else {
    currentParts.push({
      text: prompt || 'Please help me resolve this civic issue.',
    });
  }

  contents.push({ role: 'user', parts: currentParts });

  const requestBody = {
    system_instruction: {
      parts: [{ text: systemInstructionText }],
    },
    contents,
    generationConfig: {
      temperature: 0.45,
      maxOutputTokens: 2500,
    },
  };

  // Verified active model fallback chain
  const models = [
    'gemini-3-flash-preview',
    'gemini-flash-lite-latest',
    'gemini-2.5-flash',
    'gemini-flash-latest',
  ];

  for (const model of models) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 18000);
    try {
      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(requestBody),
          signal: controller.signal,
        }
      );

      if (response.ok) {
        const data = await response.json();
        const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (text && text.trim()) {
          return { text: text.trim(), model };
        }
      } else {
        const errData = await response.json().catch(() => ({}));
        console.warn(`Gemini (${model}) returned status ${response.status}:`, errData?.error?.message);
      }
    } catch (err) {
      console.warn(`Gemini API call failed on ${model}:`, err.message);
    } finally {
      clearTimeout(timeoutId);
    }
  }

  return null;
};

// Extract issue summary and location from structured "Ask AI" prompts
const extractIssueDetails = (rawMessage = '') => {
  let issueTopic = rawMessage.trim();
  let locationText = '[Mention Exact Street / Ward / Landmark]';

  // Match pattern: "How do I escalate this civic issue: <title> located at <loc>?"
  const escMatch = rawMessage.match(/civic issue:\s*(.+?)\s*(?:located at\s*(.+?))?(?:\?|$)/i);
  if (escMatch) {
    if (escMatch[1]) issueTopic = escMatch[1].trim();
    if (escMatch[2]) locationText = escMatch[2].replace(/\?.*$/, '').trim();
  } else {
    const locMatch = rawMessage.match(/(?:located at|near|at)\s+([^?.!\n]+)/i);
    if (locMatch && locMatch[1]) {
      locationText = locMatch[1].trim();
    }
  }

  return { issueTopic, locationText };
};

// Intelligent Local Civic AI Resolver (Comprehensive domain & escalation engine)
const generateLocalCivicResponse = (message, language = 'en', history = []) => {
  const m = (message || '').toLowerCase();
  const isHi = language === 'hi';
  const wantsLetter =
    m.includes('letter') ||
    m.includes('draft') ||
    m.includes('escalat') ||
    m.includes('follow up') ||
    m.includes('legal step') ||
    m.includes('लेटर') ||
    m.includes('शिकायत पत्र') ||
    m.includes('फॉर्मेट');

  const { issueTopic, locationText } = extractIssueDetails(message);

  // Include recent history for multi-turn context
  const lastUserMessages = (Array.isArray(history) ? history : [])
    .filter((h) => h.sender === 'user' || h.role === 'user')
    .map((h) => (h.text || '').toLowerCase())
    .join(' ');
  const combined = `${lastUserMessages} ${m}`;

  // 1. Electricity, Streetlights, Power Cuts & Exposed Wiring
  if (
    combined.includes('streetlight') ||
    combined.includes('street light') ||
    combined.includes('electric') ||
    combined.includes('power') ||
    combined.includes('outage') ||
    combined.includes('blackout') ||
    combined.includes('transformer') ||
    combined.includes('voltage') ||
    combined.includes('pole') ||
    combined.includes('wire') ||
    combined.includes('बिजली') ||
    combined.includes('लाइट') ||
    combined.includes('स्ट्रीट लाइट')
  ) {
    if (isHi) {
      return `⚡ स्ट्रीट लाइट और बिजली समस्या का त्वरित निवारण एवं शिकायत पत्र:

1. जिम्मेदार विभाग:
• बिजली वितरण कंपनी (DISCOM / MSEDCL / राज्य बिजली बोर्ड) और नगर निगम का स्ट्रीट लाइट प्रकोष्ठ (Electrical Wing)।

2. आधिकारिक शिकायत पोर्टल व हेल्पलाइन:
• राष्ट्रीय बिजली हेल्पलाइन: 1912 (24x7 टोल-फ्री)
• CPGRAMS राष्ट्रीय पोर्टल: https://pgportal.gov.in/
• राज्य ऊर्जा मित्र / म्युनिसिपल 311 ऐप

3. त्वरित एस्केलेशन प्रक्रिया:
• पोल नंबर और स्थान (${locationText}) के साथ 1912 पर कॉल कर डॉकेट नंबर लें।
• स्ट्रीट लाइट 48 घंटे में ठीक न होने पर ज़ोनल इलेक्ट्रिकल इंजीनियर को नीचे दिया पत्र सौंपें।
${wantsLetter ? `\n📝 औपचारिक शिकायत पत्र प्रारूप:\n\nसेवा में,\nकार्यपालक अभियंता (विद्युत प्रभाग),\nनगर निगम / स्थानीय विद्युत वितरण केंद्र (DISCOM),\nविषय: "${issueTopic}" (${locationText}) की तत्काल मरम्मत हेतु।\n\nमहोदय,\nसविनय निवेदन है कि हमारे क्षेत्र (${locationText}) में स्ट्रीट लाइट/विद्युत व्यवस्था खराब होने के कारण रात में गंभीर अंधेरा रहता है, जिससे राहगीरों की सुरक्षा और दुर्घटना का खतरा बना हुआ है।\n\nकृपया जनसुरक्षा के दृष्टिगत 24–48 घंटों के भीतर फॉल्ट सुधारने एवं लाइट चालू कराने की कृपा करें।\n\nभवदीय,\n[आपका नाम] | मोबाइल: [आपका नंबर]` : ''}`;
    }

    return `⚡ Electricity & Broken Streetlight Resolution Guide:

1. Responsible Authority:
• Municipal Corporation Electrical / Streetlight Cell & Local Electricity Distribution Company (DISCOM).

2. Official Portals & Helplines:
• National Power Outage & Streetlight Helpline: 1912 (24x7 Toll-Free)
• Central Public Grievance Portal (CPGRAMS): https://pgportal.gov.in/
• Municipal 311 App / Urja Mitra Portal (https://urjamitra.com/)

3. Step-by-Step Escalation Plan:
• Call 1912 or log in on your DISCOM / 311 app and record the Electricity Pole Number near ${locationText}.
• Obtain your Grievance Docket Number; civic charters mandate streetlight repair within 48 hours.
• If unresolved after 48 hours, escalate to the Zonal Executive Engineer (Electrical) and Superintending Engineer via CPGRAMS.
${wantsLetter ? `\n4. 📝 Ready-to-Send Formal Complaint Letter:\n\nTo,\nThe Executive Engineer (Streetlight & Electrical Wing),\nMunicipal Corporation / Local DISCOM Office,\nSubject: Urgent repair required for "${issueTopic}" at ${locationText}.\n\nRespected Sir/Madam,\nI am writing to report an urgent public safety hazard regarding ${issueTopic} at ${locationText}. Due to non-functional street lighting / electrical fault, the stretch remains dark after sunset, posing serious safety and traffic risks for residents, women, and senior citizens.\n\nAs per the Municipal Citizen Charter SLA (48-hour resolution for public lighting hazards), I kindly request you to dispatch the maintenance linemen to inspect the feeder/fixture and restore illumination immediately.\n\nYours sincerely,\n[Your Full Name]\nContact: [Your Mobile Number]\nLocation: ${locationText}` : ''}`;
  }

  // 2. Roads, Potholes & Footpaths
  if (
    combined.includes('pothole') ||
    combined.includes('road') ||
    combined.includes('highway') ||
    combined.includes('footpath') ||
    combined.includes('traffic') ||
    combined.includes('सड़क') ||
    combined.includes('खड्डे') ||
    combined.includes('रोड') ||
    combined.includes('गड्ढ')
  ) {
    if (isHi) {
      return `🚧 सड़क और गड्ढों (Potholes) की शिकायत निवारण समाधान:

1. जिम्मेदार विभाग:
• लोक निर्माण विभाग (PWD) और नगर निगम का रोड मेंटेनेंस सेल।

2. तुरंत शिकायत दर्ज करने के माध्यम:
• सिटी 311 ऐप (GPS लोकेशन व फोटो के साथ) और CPGRAMS (https://pgportal.gov.in/)।

3. आधिकारिक हेल्पलाइन:
• सिटी टोल-फ्री हेल्पलाइन: 1800-11-0093 / 311 / सीएम हेल्पलाइन: 1076
${wantsLetter ? `\n📝 नगर निगम / PWD को आवेदन पत्र:\n\nसेवा में,\nकार्यपालक अभियंता, लोक निर्माण विभाग (PWD) / नगर निगम,\nविषय: "${issueTopic}" (${locationText}) की तत्काल मरम्मत हेतु।\n\nमहोदय,\nहमारे क्षेत्र (${locationText}) की सड़क पर गहरे गड्ढे बनने से दुर्घटनाओं का गंभीर खतरा है। जनसुरक्षा हेतु 48 घंटों में डामरीकरण/पैचिंग कार्य पूर्ण कराने की कृपा करें।\n\nप्रार्थी: [आपका नाम] | मोबाइल: [आपका नंबर]` : ''}`;
    }

    return `🚧 Road Potholes & Infrastructure Resolution Guide:

1. Responsible Authorities:
• City Municipal Corporation (Engineering Wing) & State Public Works Department (PWD).

2. Official Portals & Helplines:
• Central Public Grievance Portal (CPGRAMS): https://pgportal.gov.in/
• Municipal 311 App | Toll-Free Helpline: 311 / 1800-11-0093 | CM Cell: 1076

3. Step-by-Step Escalation Plan:
• Capture 2 clear photos of the damage near ${locationText} with GPS location attached.
• Submit under "Roads & Infrastructure Repair" and save the Docket ID (48–72 hour patching SLA).
• Escalate unaddressed hazards to the Zonal Executive Engineer citing Section 133 CrPC (public nuisance/safety).
${wantsLetter ? `\n4. 📝 Ready-to-Send Formal Complaint Letter:\n\nTo,\nThe Executive Engineer,\nPublic Works Department (PWD) / Municipal Corporation,\nSubject: Urgent repair and resurfacing required for "${issueTopic}" at ${locationText}.\n\nRespected Sir/Madam,\nI am writing to draw your urgent attention to severely damaged road conditions (${issueTopic}) at ${locationText}. Hazardous craters are causing two-wheeler skidding and heavy traffic congestion.\n\nUnder the Municipal Citizen Charter (48–72 hour repair mandate), please inspect the site and execute bituminous patching immediately.\n\nYours sincerely,\n[Your Full Name]\nContact: [Your Mobile Number]\nLocation: ${locationText}` : ''}`;
  }

  // 3. Sanitation, Garbage & Waste Dumps
  if (
    combined.includes('garbage') ||
    combined.includes('waste') ||
    combined.includes('dustbin') ||
    combined.includes('sanitation') ||
    combined.includes('dump') ||
    combined.includes('trash') ||
    combined.includes('clean') ||
    combined.includes('कचरा') ||
    combined.includes('कूड़ा') ||
    combined.includes('बदबू') ||
    combined.includes('सफाई')
  ) {
    if (isHi) {
      return `🗑️ कचरा और गंदगी की समस्या का त्वरित समाधान:

1. जिम्मेदार विभाग:
• नगर निगम का ठोस अपशिष्ट प्रबंधन विभाग (Solid Waste Management Cell)।

2. शिकायत पोर्टल व हेल्पलाइन:
• भारत सरकार का "स्वच्छता-MoHUA" ऐप (12 घंटे में कचरा उठाने की समय-सीमा)।
• स्वच्छ भारत राष्ट्रीय टोल-फ्री हेल्पलाइन: 1969 | स्वच्छता कॉल सेंटर: 14420
${wantsLetter ? `\n📝 स्वच्छता अधिकारी को शिकायत पत्र:\n\nसेवा में,\nमुख्य स्वास्थ्य अधिकारी / सेनेटरी इंस्पेक्टर,\nनगर निगम ठोस अपशिष्ट प्रबंधन प्रभाग,\nविषय: ${locationText} से कचरा निस्तारण एवं सफाई हेतु।\n\nमहोदय,\n${locationText} पर कई दिनों से कचरे का ढेर लगा होने से बदबू व बीमारी का खतरा बढ़ गया है। कृपया 12 घंटे के भीतर कचरा वाहन भेजकर क्षेत्र को स्वच्छ कराएं।\n\nभवदीय: [आपका नाम]` : ''}`;
    }

    return `🗑️ Sanitation & Overflowing Garbage Resolution Guide:

1. Responsible Department:
• Solid Waste Management (SWM) Wing, City Municipal Corporation.

2. Official Portals & Helplines:
• "Swachhata-MoHUA" App (12-hour resolution SLA monitored by MoHUA)
• National Sanitation Helpline: 1969 | Municipal Call Center: 14420 / 311

3. Action & Escalation Plan:
• Capture geo-tagged photo of the waste dump at ${locationText} on the Swachhata App.
• Ticket auto-routes to your Ward Sanitary Inspector; escalate to Chief Medical Officer of Health (CMOH) if unresolved in 24 hours.
${wantsLetter ? `\n4. 📝 Ready-to-Send Formal Complaint Letter:\n\nTo,\nThe Chief Medical Officer of Health / Ward Sanitary Inspector,\nSolid Waste Management Wing, Municipal Corporation,\nSubject: Urgent clearance required for "${issueTopic}" at ${locationText}.\n\nRespected Sir/Madam,\nUncollected garbage at ${locationText} is creating severe foul odor, stray animal congregation, and vector-borne health hazards for residents. Please deploy a waste compactor vehicle and carry out lime spraying/disinfection within 12 hours.\n\nYours sincerely,\n[Your Full Name]\nContact: [Your Mobile Number]` : ''}`;
  }

  // 4. Water Supply, Pipeline Leakage & Contaminated Water
  if (
    combined.includes('water') ||
    combined.includes('leak') ||
    combined.includes('pipeline') ||
    combined.includes('sewage') ||
    combined.includes('drain') ||
    combined.includes('ganda pani') ||
    combined.includes('पानी') ||
    combined.includes('नल') ||
    combined.includes('जल') ||
    combined.includes('नाली') ||
    combined.includes('सीवर')
  ) {
    if (isHi) {
      return `🚰 दूषित पानी, लीकेज और सीवर समस्या का समाधान:

1. जिम्मेदार विभाग:
• राज्य जल बोर्ड / जन स्वास्थ्य यांत्रिकी विभाग (PHED) / नगर निगम जल आपूर्ति विंग।

2. शिकायत पोर्टल व हेल्पलाइन:
• केंद्रीय जल आपूर्ति और सीवरेज हेल्पलाइन: 1916 (24x7 टोल-फ्री) | CPGRAMS: https://pgportal.gov.in/
${wantsLetter ? `\n📝 जल बोर्ड को शिकायत पत्र:\n\nसेवा में,\nकार्यपालक अभियंता (जल एवं सीवर),\nराज्य जल बोर्ड / नगर निगम,\nविषय: ${locationText} में पेयजल/सीवरेज समस्या (${issueTopic}) के त्वरित समाधान हेतु।\n\nमहोदय,\nहमारे क्षेत्र (${locationText}) में जल रिसाव/दूषित पानी की गंभीर समस्या है जिससे जलजनित रोगों का खतरा है। कृपया तुरंत जांच टीम भेजकर मरम्मत कराएं।\n\nभवदीय: [आपका नाम]` : ''}`;
    }

    return `🚰 Water Contamination, Pipeline Leak & Drainage Resolution:

1. Responsible Authorities:
• State Jal Board (Water Supply & Sewerage Board) / Public Health Engineering Dept (PHED).

2. Official Portals & Helplines:
• Central Water & Sewerage Helpline: 1916 (24x7 Toll-Free)
• CPGRAMS Portal: https://pgportal.gov.in/ | Drainage Cell: 311

3. Escalation Procedure:
• Call 1916 immediately for a priority docket under "Potable Water Contamination / Pipeline Burst".
• Request emergency water quality lab testing or subsidized tanker supply if needed.
${wantsLetter ? `\n4. 📝 Ready-to-Send Formal Complaint Letter:\n\nTo,\nThe Executive Engineer (Water Works & Sewerage),\nMunicipal Jal Board / PHED,\nSubject: Emergency intervention required for "${issueTopic}" at ${locationText}.\n\nRespected Sir/Madam,\nResidents near ${locationText} are facing acute hardship due to ${issueTopic}, creating water wastage and contamination risks. Kindly depute a technical team to inspect, arrest leakage, and test potable quality within 24 hours.\n\nYours sincerely,\n[Your Full Name]\nContact: [Your Mobile Number]` : ''}`;
  }

  // 5. Government Welfare Schemes (Healthcare, Pensions, Scholarships, Ration Cards)
  if (
    combined.includes('ayushman') ||
    combined.includes('pm-jay') ||
    combined.includes('pmjay') ||
    combined.includes('healthcare') ||
    combined.includes('hospital') ||
    combined.includes('आयुष्मान') ||
    combined.includes('स्वास्थ्य')
  ) {
    return isHi
      ? `🏥 आयुष्मान भारत (PM-JAY) पात्रता व दस्तावेज मार्गदर्शिका:\n\n• लाभ: प्रति परिवार ₹5 लाख प्रति वर्ष तक कैशलेस अस्पताल उपचार।\n• पात्रता: SECC 2011 सूचीबद्ध परिवार, अंत्योदय (AAY) या पात्र राशन कार्ड धारक तथा 70+ वर्ष के सभी वरिष्ठ नागरिक।\n• आवश्यक दस्तावेज: आधार कार्ड, राशन कार्ड / पारिवारिक पहचान पत्र, आधार से लिंक मोबाइल नंबर।\n• आधिकारिक पोर्टल: https://pmjay.gov.in/ | हेल्पलाइन: 14555 / 104`
      : `🏥 Ayushman Bharat Healthcare (PM-JAY) — Eligibility & Documents Guide:\n\n1. Coverage Benefit: Cashless hospitalization up to ₹5,00,000 per family/year across 27,000+ empaneled hospitals.\n2. Eligibility: Families listed in SECC 2011 database, Priority Household / Antyodaya Ration Card holders, and all Senior Citizens aged 70+.\n3. Required Documents:\n• Aadhaar Card (for e-KYC verification)\n• Ration Card / Family ID Document\n• Aadhaar-linked Mobile Number\n4. Official Portal & Helpline: https://pmjay.gov.in/ | Toll-Free: 14555 or 104`;
  }

  if (
    combined.includes('pension') ||
    combined.includes('social security') ||
    combined.includes('nsap') ||
    combined.includes('old age') ||
    combined.includes('widow') ||
    combined.includes('disability') ||
    combined.includes('पेंशन')
  ) {
    return isHi
      ? `🏛️ सामाजिक सुरक्षा एवं पेंशन योजनाएं (NSAP) — पात्रता और दस्तावेज:\n\n• पात्रता: वरिष्ठ नागरिक (60+ वर्ष), 40%+ दिव्यांगजन, अथवा बीपीएल परिवार की विधवा महिलाएं।\n• आवश्यक दस्तावेज: आधार कार्ड, तहसीलदार द्वारा जारी आय प्रमाण पत्र, आयु प्रमाण पत्र (जन्म प्रमाण पत्र/वोटर आईडी), आधार-लिंक बैंक पासबुक।\n• आधिकारिक पोर्टल: https://nsap.nic.in/ | हेल्पलाइन: 1950`
      : `🏛️ Social Security & Pension Schemes (NSAP) — Eligibility & Documents:\n\n1. Eligibility Criteria:\n• Old Age Pension: Citizens aged 60+ belonging to BPL / eligible income brackets.\n• Disability Pension: Persons with 40%+ certified disability.\n• Widow Pension: Widowed women aged 18–79 from eligible households.\n2. Required Documents:\n• Self-attested Aadhaar Card copy\n• Income Certificate from Tehsildar / Revenue Officer\n• Age Proof (Birth Certificate / Voter ID)\n• Aadhaar-seeded Bank Passbook\n3. Official Portal & Helpline: https://nsap.nic.in/ | Toll-Free: 1950`;
  }

  if (
    combined.includes('scholarship') ||
    combined.includes('education') ||
    combined.includes('student') ||
    combined.includes('grant') ||
    combined.includes('छात्रवृत्ति') ||
    combined.includes('शिक्षा')
  ) {
    return isHi
      ? `🎓 राष्ट्रीय छात्रवृत्ति पोर्टल (NSP) — पात्रता और दस्तावेज:\n\n• पात्रता: पिछली परीक्षा में न्यूनतम 50% अंक और वार्षिक पारिवारिक आय ₹2.5 लाख से कम।\n• आवश्यक दस्तावेज: छात्र का आधार कार्ड, पिछली कक्षा की मार्कशीट, स्कूल/कॉलेज से बोनाफाइड प्रमाण पत्र, आय प्रमाण पत्र, और बैंक पासबुक।\n• आधिकारिक पोर्टल: https://scholarships.gov.in/ | हेल्पलाइन: 0120-6619540 / 1800-11-2020`
      : `🎓 National Scholarship & Education Portal (NSP) — Eligibility & Documents:\n\n1. Eligibility: School & college students with ≥50% marks in the previous academic year and family annual income below ₹2.5 Lakhs (paid via DBT).\n2. Required Documents:\n• Student Aadhaar Card / Enrollment ID\n• Previous Year Academic Marksheet\n• Bonafide Student Certificate from Institution\n• Family Annual Income Certificate\n• Active Student Bank Account Passbook\n3. Official Portal & Helpline: https://scholarships.gov.in/ | Helpline: 1800-11-2020 / 0120-6619540`;
  }

  if (
    combined.includes('ration') ||
    combined.includes('nfsa') ||
    combined.includes('grain') ||
    combined.includes('food') ||
    combined.includes('राशन')
  ) {
    return isHi
      ? `🌾 एक राष्ट्र एक राशन कार्ड (NFSA) — पात्रता और दस्तावेज:\n\n• पात्रता: अंत्योदय अन्न योजना (AAY) और प्राथमिकता वाले परिवार (PHH) के अंतर्गत पात्र नागरिक।\n• आवश्यक दस्तावेज: मुखिया व परिवार के सभी सदस्यों का आधार कार्ड, निवास प्रमाण पत्र (बिजली/पानी बिल), पासपोर्ट फोटो व एलपीजी विवरण।\n• आधिकारिक पोर्टल: https://nfsa.gov.in/ | हेल्पलाइन: 1967`
      : `🌾 One Nation One Ration Card (NFSA) — Eligibility & Documents:\n\n1. Eligibility: Households covered under Antyodaya Anna Yojana (AAY) or Priority Household (PHH) categories nationwide.\n2. Required Documents:\n• Aadhaar Cards of Head of Household and all family members\n• Proof of Residence (Electricity / Water Bill)\n• Passport-size family photographs & LPG connection ID\n3. Official Portal & Helpline: https://nfsa.gov.in/ | Toll-Free Ration Helpline: 1967`;
  }

  // 6. Custom Escalation / Complaint Letter Request for ANY specific issue described by user
  if (wantsLetter || m.length > 25) {
    if (isHi) {
      return `📋 नागरिक शिकायत समाधान एवं एस्केलेशन गाइड (${issueTopic}):

1. जिम्मेदार विभाग:
• स्थानीय नगर निगम / जिला लोक शिकायत प्रकोष्ठ (District Grievance Redressal Cell)।

2. शिकायत दर्ज करने के आधिकारिक पोर्टल व हेल्पलाइन:
• राष्ट्रीय जन शिकायत पोर्टल (CPGRAMS): https://pgportal.gov.in/
• राज्य मुख्यमंत्री हेल्पलाइन: 1076 / 181 | सिटी हेल्पलाइन: 311

3. शिकायत पत्र प्रारूप:
सेवा में,
नगर आयुक्त / जिलाधिकारी महोदय,
स्थान: ${locationText}
विषय: "${issueTopic}" के त्वरित समाधान एवं कार्रवाई हेतु।

महोदय,
मैं आपका ध्यान ${locationText} पर हो रही समस्या (${issueTopic}) की ओर आकृष्ट करना चाहता हूँ, जिससे स्थानीय नागरिकों को भारी असुविधा हो रही है। कृपया संबंधित अधिकारी को निर्देश देकर 7 कार्यदिवस में समाधान कराने की कृपा करें।

भवदीय,
[आपका नाम] | मोबाइल: [आपका नंबर]`;
    }

    return `📋 Civic Grievance Escalation & Resolution Roadmap:

• Reported Issue: ${issueTopic}
• Location: ${locationText}

1. Responsible Authority:
• City Municipal Corporation Zonal Office / District Collectorate Public Grievance Cell.

2. Official Escalation Portals & Helplines:
• Central Public Grievance Portal (CPGRAMS): https://pgportal.gov.in/
• Citizen Civic Helpline: 311 | State CM Grievance Helpline: 1076 / 1800-11-0093

3. Step-by-Step Escalation Plan:
• Attach geo-tagged photos and log a docket on CPGRAMS (pgportal.gov.in) under the Municipal / Urban Affairs category.
• Municipal Citizen Charters stipulate inspection within 48 hours and Action Taken Report (ATR) within 7 days.
• If unresolved after 7 days, file a Level-2 Escalation Appeal quoting your original Docket ID.

4. 📝 Ready-to-Send Formal Complaint Letter:

To,
The Municipal Commissioner / District Public Grievance Officer,
Subject: Urgent escalation and resolution required for "${issueTopic}" at ${locationText}.

Respected Sir/Madam,
I wish to formally bring to your urgent notice an unresolved civic issue regarding ${issueTopic} at ${locationText}. This condition is causing significant inconvenience and safety risks for residents in the locality.

I kindly request that the concerned zonal engineer / nodal officer inspect ${locationText}, issue a priority work order, and communicate the Action Taken Report (ATR) at the earliest.

Yours sincerely,
[Your Full Name]
Contact: [Your Mobile Number]
Location: ${locationText}`;
  }

  // Default greeting response (only for short greetings like "hi" / "hello")
  if (isHi) {
    return `🇮🇳 सिविककनेक्ट नागरिक सहायता केंद्र:

मैं सड़क गड्ढे, कचरा, जलभराव, बिजली कटौती, स्ट्रीट लाइट, पेंशन और आयुष्मान भारत जैसी सरकारी योजनाओं में आपकी मदद कर सकता हूँ।

कृपया अपनी समस्या लिखें या माइक से बोलें (जैसे: "सड़क पर गड्ढा है", "स्ट्रीट लाइट बंद है", या "आयुष्मान कार्ड कैसे बनवाएं")।`;
  }

  return `🇮🇳 CivicConnect Citizen Grievance Assistant:

I can guide you on resolving civic issues (road potholes, uncollected garbage, water pipeline leaks, power outages, broken streetlights, sewage blockage) and applying for government welfare schemes.

Please describe your civic issue (e.g., "broken streetlight in ward 14", "pothole on my road", "Ayushman Bharat eligibility"). I will identify the exact municipal department, provide the official 24x7 helpline, and draft an escalation letter for you.`;
};

// GET /api/chat/history
router.get('/history', (req, res) => {
  try {
    const history = localDb.getChatHistory(50);
    res.json({ success: true, history });
  } catch (error) {
    console.error('Chat history error:', error);
    res.status(500).json({ error: 'Failed to fetch chat history' });
  }
});

// POST /api/chat/message
router.post('/message', async (req, res) => {
  try {
    const {
      message,
      language = 'en',
      apiKey = null,
      audioData = null,
      mimeType = null,
      history = [],
    } = req.body;

    if (!message && !audioData) {
      return res.status(400).json({ error: 'Message or audio data is required' });
    }

    const trimmed = (message || '').trim();
    let replyText = null;
    let provider = 'local_ai';

    // In test mode, immediately utilize the deterministic intelligent civic engine
    if (process.env.NODE_ENV === 'test') {
      replyText = generateLocalCivicResponse(trimmed, language, history);
      provider = 'local_civic_engine';
    } else {
      // 1. Try Gemini API first (with full multi-turn conversation memory)
      try {
        const audioPayload = audioData ? { data: audioData, mimeType } : null;
        const geminiResult = await callGeminiAPI(trimmed, language, apiKey, audioPayload, history);
        if (geminiResult && geminiResult.text) {
          replyText = geminiResult.text;
          provider = geminiResult.model || 'gemini-3-flash-preview';
        }
      } catch (err) {
        console.warn('Gemini invocation bypassed:', err.message);
      }

      // 2. Handle fallback intelligently
      if (!replyText) {
        if (audioData && !trimmed) {
          replyText =
            language === 'hi'
              ? '🎙️ आपकी वॉयस रिकॉर्डिंग प्राप्त हुई, लेकिन अभी AI ट्रांसक्रिप्शन सर्वर व्यस्त है। कृपया नीचे अपनी समस्या संक्षेप में लिखें (जैसे "स्ट्रीट लाइट बंद है" या "सड़क पर गड्ढा") या API Key जांचें।'
              : '🎙️ Voice recording received! However, live Gemini audio transcription is temporarily busy/quota-limited right now. Please type a short keyword (e.g., "broken streetlight" or "pothole") or update your Gemini API Key via the 🔑 API Key button above.';
          provider = 'audio_fallback_notice';
        } else {
          replyText = generateLocalCivicResponse(trimmed, language, history);
          provider = 'local_civic_engine';
        }
      }
    }

    // Save record to local storage
    localDb.saveChatMessage({
      userMessage: trimmed || '[Voice Audio Query]',
      botResponse: replyText,
      language,
      provider,
    });

    res.json({
      userMessage: trimmed || '[Voice Audio Query]',
      botResponse: replyText,
      reply: replyText,
      response: replyText,
      language,
      provider,
      engine: provider,
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    console.error('Chat processing error:', error);
    res.status(500).json({ error: 'Chat processing failed' });
  }
});

module.exports = router;
