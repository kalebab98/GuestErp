-- Stadium Apartments stay guide. Run once in the existing Guest Exp project.
-- Only seeds the new nested stayGuide field in portal_branding when absent.
-- Does NOT replace existing branding, Wi-Fi, categories, FAQs, QR codes, permissions or records.
BEGIN;
INSERT INTO guestcare.settings AS settings (key, value, description)
VALUES ('portal_branding', jsonb_build_object('stayGuide', $guide$
{
  "website": "https://stadiumapartments.net/",
  "sections": [
    {
      "id": "arrival",
      "text": {
        "en": {
          "title": "Check-in & check-out",
          "body": "Check-in from 3:00 PM. Check-out by 11:00 AM. Ask reception or building staff in advance if you need a different time."
        },
        "am": {
          "title": "መግቢያና መውጫ",
          "body": "መግቢያ ከ3:00 PM (ከሰዓት በኋላ)፤ መውጫ እስከ 11:00 AM (ጠዋት)። ሌላ ሰዓት ከፈለጉ አስቀድመው ሪሴፕሽንን ወይም የሕንፃውን ሰራተኛ ያነጋግሩ።"
        },
        "ar": {
          "title": "الوصول والمغادرة",
          "body": "تسجيل الوصول من الساعة 3:00 مساءً والمغادرة بحلول 11:00 صباحًا. إذا احتجت إلى وقت مختلف، تواصل مسبقًا مع الاستقبال أو موظفي المبنى."
        },
        "fr": {
          "title": "Arrivée et départ",
          "body": "Arrivée à partir de 15 h. Départ avant 11 h. Pour un autre horaire, demandez à l’avance à la réception ou au personnel du bâtiment."
        }
      }
    },
    {
      "id": "quiet",
      "text": {
        "en": {
          "title": "Quiet hours: 11 PM – 7 AM",
          "body": "Keep noise down between 11:00 PM and 7:00 AM and be considerate of other guests and neighbours at all times."
        },
        "am": {
          "title": "የጸጥታ ሰዓት፦ 11 PM – 7 AM",
          "body": "ከ11:00 PM (ማታ) እስከ 7:00 AM (ጠዋት) ድረስ ድምፅን ይቀንሱ። ሌሎችን እንግዶችና ጎረቤቶች ሁልጊዜ ያክብሩ።"
        },
        "ar": {
          "title": "ساعات الهدوء: 11 مساءً – 7 صباحًا",
          "body": "يرجى خفض الضوضاء بين الساعة 11 مساءً و7 صباحًا ومراعاة الضيوف والجيران في جميع الأوقات."
        },
        "fr": {
          "title": "Heures de calme : 23 h – 7 h",
          "body": "Limitez le bruit entre 23 h et 7 h et respectez les autres voyageurs et les voisins à tout moment."
        }
      }
    },
    {
      "id": "smoking",
      "text": {
        "en": {
          "title": "No smoking or vaping inside",
          "body": "Smoking and vaping are not allowed inside the unit. Use the balcony with the doors closed, or go outside the building."
        },
        "am": {
          "title": "በውስጥ ማጨስ ክልክል ነው",
          "body": "በአፓርታማው ውስጥ ሲጋራና ኤሌክትሮኒክ ሲጋራ ማጨስ አይፈቀድም። በረንዳ ላይ በሩን ዘግተው ወይም ከሕንፃው ውጭ ይጠቀሙ።"
        },
        "ar": {
          "title": "ممنوع التدخين والتدخين الإلكتروني داخل الشقة",
          "body": "يُمنع التدخين والسجائر الإلكترونية داخل الشقة. استخدم الشرفة مع إغلاق الأبواب أو اخرج من المبنى."
        },
        "fr": {
          "title": "Interdiction de fumer et de vapoter à l’intérieur",
          "body": "Il est interdit de fumer ou de vapoter dans le logement. Utilisez le balcon, portes fermées, ou allez à l’extérieur du bâtiment."
        }
      }
    },
    {
      "id": "pets",
      "text": {
        "en": {
          "title": "No pets",
          "body": "Pets are not allowed in the units. Service animals are welcome."
        },
        "am": {
          "title": "የቤት እንስሳት ክልክል ናቸው",
          "body": "የቤት እንስሳት በአፓርታማው ውስጥ አይፈቀዱም። የአገልግሎት እንስሳት ግን ይፈቀዳሉ።"
        },
        "ar": {
          "title": "لا يُسمح بالحيوانات الأليفة",
          "body": "لا يُسمح بالحيوانات الأليفة في الوحدات. يُرحب بحيوانات الخدمة."
        },
        "fr": {
          "title": "Animaux domestiques interdits",
          "body": "Les animaux domestiques ne sont pas autorisés. Les animaux d’assistance sont les bienvenus."
        }
      }
    },
    {
      "id": "guests",
      "text": {
        "en": {
          "title": "Registered guests & extra guest fees",
          "body": "Only guests on the booking may stay overnight: maximum 4 in a 2-bedroom unit and 6 in a 3-bedroom unit, including infants. Extra overnight guests must be approved and registered at reception. Extra guests after 4: $10/person/night (1,600 ETB). Day visitors must sign in at reception."
        },
        "am": {
          "title": "የተመዘገቡ እንግዶችና ተጨማሪ ክፍያ",
          "body": "በቦታ ማስያዣው የተመዘገቡ ብቻ ማደር ይችላሉ። ባለ2 መኝታ ክፍል እስከ 4፣ ባለ3 መኝታ ክፍል እስከ 6 ሰዎች (ሕፃናትን ጨምሮ)። ተጨማሪ የሚያድሩ እንግዶች በሪሴፕሽን ፈቃድና ምዝገባ ያስፈልጋቸዋል። ከ4 በላይ ለእያንዳንዱ ሰው በአንድ ሌሊት $10 (1,600 ETB)። የቀን ጎብኚዎች ሪሴፕሽን ላይ ይመዝገቡ።"
        },
        "ar": {
          "title": "الضيوف المسجلون ورسوم الضيف الإضافي",
          "body": "يُسمح بالمبيت فقط للضيوف المسجلين في الحجز: بحد أقصى 4 أشخاص في شقة بغرفتي نوم و6 في شقة بثلاث غرف، بمن فيهم الرضع. يجب الموافقة على الضيوف الإضافيين وتسجيلهم في الاستقبال. لكل ضيف إضافي بعد 4 أشخاص: 10 دولارات (1,600 ETB) للشخص في الليلة. يجب تسجيل الزوار النهاريين في الاستقبال."
        },
        "fr": {
          "title": "Voyageurs enregistrés et supplément",
          "body": "Seuls les voyageurs inscrits sur la réservation peuvent passer la nuit : 4 maximum dans un logement de 2 chambres et 6 dans un logement de 3 chambres, nourrissons compris. Les voyageurs supplémentaires doivent être approuvés et enregistrés à la réception. Au-delà de 4 : 10 $ (1 600 ETB) par personne et par nuit. Les visiteurs de jour doivent s’inscrire à la réception."
        }
      }
    },
    {
      "id": "shared",
      "text": {
        "en": {
          "title": "Respect shared spaces",
          "body": "Keep hallways, stairs and other shared areas clean, tidy and clear. Be considerate of other guests and neighbours."
        },
        "am": {
          "title": "የጋራ ቦታዎችን ያክብሩ",
          "body": "መተላለፊያዎች፣ ደረጃዎችና የጋራ ቦታዎች ንጹህ፣ ሥርዓታማና ክፍት ይሁኑ። እንግዶችና ጎረቤቶችን ያክብሩ።"
        },
        "ar": {
          "title": "احترام المساحات المشتركة",
          "body": "حافظ على نظافة وترتيب الممرات والسلالم والمساحات المشتركة وخلوها من العوائق. راعِ الضيوف والجيران."
        },
        "fr": {
          "title": "Respect des espaces communs",
          "body": "Gardez les couloirs, escaliers et espaces communs propres, rangés et dégagés. Respectez les voyageurs et les voisins."
        }
      }
    },
    {
      "id": "care",
      "text": {
        "en": {
          "title": "Look after your unit",
          "body": "Keep the kitchen and bathroom tidy, turn off lights and taps when you go out, and place rubbish in the bins provided."
        },
        "am": {
          "title": "አፓርታማዎን ይንከባከቡ",
          "body": "ወጥ ቤትና መታጠቢያ ክፍል ንጹህ ያድርጉ። ሲወጡ መብራትና የውሃ ቧንቧ ይዝጉ፤ ቆሻሻን በተዘጋጁት ማስቀመጫዎች ይጣሉ።"
        },
        "ar": {
          "title": "العناية بالشقة",
          "body": "حافظ على ترتيب المطبخ والحمام، وأطفئ الأنوار وأغلق الصنابير عند الخروج، وضع النفايات في الحاويات المخصصة."
        },
        "fr": {
          "title": "Prenez soin du logement",
          "body": "Gardez la cuisine et la salle de bain rangées, éteignez les lumières et fermez les robinets en sortant, et jetez les déchets dans les poubelles prévues."
        }
      }
    },
    {
      "id": "electricity",
      "text": {
        "en": {
          "title": "Electricity",
          "body": "Avoid using multiple high-power appliances at the same time. If the electricity goes out, contact reception for assistance."
        },
        "am": {
          "title": "የኤሌክትሪክ አጠቃቀም",
          "body": "በአንድ ጊዜ ብዙ ኃይል የሚጠቀሙ መሣሪያዎችን አይጠቀሙ። ኤሌክትሪክ ከተቋረጠ ሪሴፕሽንን ያነጋግሩ።"
        },
        "ar": {
          "title": "الكهرباء",
          "body": "تجنب استخدام عدة أجهزة عالية الاستهلاك في الوقت نفسه. عند انقطاع الكهرباء، اتصل بالاستقبال للمساعدة."
        },
        "fr": {
          "title": "Électricité",
          "body": "Évitez d’utiliser plusieurs appareils très puissants simultanément. En cas de coupure, contactez la réception."
        }
      }
    },
    {
      "id": "safety",
      "text": {
        "en": {
          "title": "Safety first",
          "body": "Burning charcoal, incense or other open-flame materials is prohibited inside apartments and shared building areas. Do not cover or disconnect smoke and carbon monoxide alarms. Security cameras are located in exterior and common areas only."
        },
        "am": {
          "title": "ደህንነት ቅድሚያ",
          "body": "በአፓርታማዎችና በጋራ ቦታዎች ከሰል፣ ዕጣን ወይም ሌላ ግልጽ እሳት ማንደድ ክልክል ነው። የጭስና የካርቦን ሞኖክሳይድ ማስጠንቀቂያዎችን አይሸፍኑ ወይም አያቋርጡ። የደህንነት ካሜራዎች በውጭና በጋራ ቦታዎች ብቻ ናቸው።"
        },
        "ar": {
          "title": "السلامة أولًا",
          "body": "يُحظر حرق الفحم أو البخور أو أي مواد ذات لهب مكشوف داخل الشقق والمناطق المشتركة. لا تغطِّ أو تفصل أجهزة إنذار الدخان وأول أكسيد الكربون. توجد كاميرات المراقبة في الخارج والمناطق المشتركة فقط."
        },
        "fr": {
          "title": "La sécurité avant tout",
          "body": "Il est interdit de brûler du charbon, de l’encens ou toute autre matière à flamme nue dans les logements ou espaces communs. Ne couvrez ni ne débranchez les détecteurs de fumée et de monoxyde de carbone. Les caméras sont situées uniquement à l’extérieur et dans les espaces communs."
        }
      }
    },
    {
      "id": "housekeeping",
      "text": {
        "en": {
          "title": "Housekeeping, laundry & extra beds",
          "body": "Included: housekeeping twice per week; 2 laundry loads per week (5 kg each).\nExtra laundry load: $10 (1,600 ETB) per load.\nExtra housekeeping: $6 (1,000 ETB) per service.\nExtra bed on request: $10/night (1,600 ETB)."
        },
        "am": {
          "title": "የጽዳት፣ የልብስ ማጠብና ተጨማሪ አልጋ",
          "body": "በክፍያው የተካተቱ፦ በሳምንት 2 ጊዜ ጽዳት፤ በሳምንት 2 ጊዜ ልብስ ማጠብ (እያንዳንዱ 5 ኪ.ግ)።\nተጨማሪ የልብስ ማጠብ፦ በአንድ ጊዜ $10 (1,600 ETB)።\nተጨማሪ ጽዳት፦ $6 (1,000 ETB)።\nበጥያቄ ተጨማሪ አልጋ፦ በሌሊት $10 (1,600 ETB)።"
        },
        "ar": {
          "title": "التنظيف والغسيل والأسرّة الإضافية",
          "body": "الخدمات المشمولة: التنظيف مرتين أسبوعيًا؛ غسلتان أسبوعيًا (5 كغ لكل غسلة).\nغسلة إضافية: 10 دولارات (1,600 ETB) لكل غسلة.\nتنظيف إضافي: 6 دولارات (1,000 ETB) لكل خدمة.\nسرير إضافي عند الطلب: 10 دولارات (1,600 ETB) في الليلة."
        },
        "fr": {
          "title": "Ménage, blanchisserie et lits supplémentaires",
          "body": "Inclus : ménage deux fois par semaine ; 2 lessives par semaine (5 kg chacune).\nLessive supplémentaire : 10 $ (1 600 ETB) par charge.\nMénage supplémentaire : 6 $ (1 000 ETB) par prestation.\nLit supplémentaire sur demande : 10 $ (1 600 ETB) par nuit."
        }
      }
    },
    {
      "id": "keys",
      "text": {
        "en": {
          "title": "Lock up & lost key cards",
          "body": "Lock doors and windows when you leave and at checkout. Keep your key safe. Lost key card replacement fee: $30 (5,000 ETB)."
        },
        "am": {
          "title": "መቆለፍና የጠፋ የቁልፍ ካርድ",
          "body": "ሲወጡና ቆይታዎን ሲያጠናቅቁ በሮችንና መስኮቶችን ይቆልፉ። ቁልፍዎን ይጠብቁ። የጠፋ የቁልፍ ካርድ መተኪያ ክፍያ፦ $30 (5,000 ETB)።"
        },
        "ar": {
          "title": "إغلاق الأبواب وبطاقات المفاتيح المفقودة",
          "body": "أغلق الأبواب والنوافذ عند الخروج وعند المغادرة النهائية. حافظ على مفتاحك. رسوم استبدال بطاقة مفتاح مفقودة: 30 دولارًا (5,000 ETB)."
        },
        "fr": {
          "title": "Verrouillage et cartes-clés perdues",
          "body": "Verrouillez portes et fenêtres en sortant et au départ. Gardez votre clé en sécurité. Remplacement d’une carte-clé perdue : 30 $ (5 000 ETB)."
        }
      }
    },
    {
      "id": "damage",
      "text": {
        "en": {
          "title": "Report problems & damage",
          "body": "Tell reception or building staff promptly about anything damaged or not working. Damage is assessed during your stay: replacement cost (labour + materials) + 20% admin fee."
        },
        "am": {
          "title": "ችግርና ጉዳት ያሳውቁ",
          "body": "የተበላሸ ወይም የማይሰራ ነገር ካለ ወዲያውኑ ሪሴፕሽንን ወይም ሰራተኛን ያሳውቁ። ጉዳት በቆይታዎ ወቅት ይገመገማል፦ የመተኪያ ወጪ (የሥራ + የቁሳቁስ) + 20% የአስተዳደር ክፍያ።"
        },
        "ar": {
          "title": "الإبلاغ عن المشكلات والأضرار",
          "body": "أبلغ الاستقبال أو موظفي المبنى فورًا عن أي تلف أو عطل. تُقيّم الأضرار أثناء إقامتك: تكلفة الاستبدال (العمالة والمواد) + رسوم إدارية 20%."
        },
        "fr": {
          "title": "Signaler les problèmes et dommages",
          "body": "Signalez rapidement à la réception ou au personnel tout dommage ou dysfonctionnement. Les dommages sont évalués pendant le séjour : coût de remplacement (main-d’œuvre et matériaux) + 20 % de frais administratifs."
        }
      }
    },
    {
      "id": "departure",
      "text": {
        "en": {
          "title": "Before you leave",
          "body": "Turn off lights and taps, close and lock windows and doors, return your key to reception, and leave the unit tidy. Thank you, and enjoy your stay!"
        },
        "am": {
          "title": "ከመውጣትዎ በፊት",
          "body": "መብራቶችንና የውሃ ቧንቧዎችን ይዝጉ፣ መስኮቶችንና በሮችን ይቆልፉ፣ ቁልፉን ለሪሴፕሽን ይመልሱ፣ አፓርታማውን ንጹህ ይተዉ። እናመሰግናለን፣ መልካም ቆይታ!"
        },
        "ar": {
          "title": "قبل المغادرة",
          "body": "أطفئ الأنوار وأغلق الصنابير والنوافذ والأبواب وأقفلها، وأعد المفتاح إلى الاستقبال واترك الشقة مرتبة. شكرًا ونتمنى لك إقامة ممتعة!"
        },
        "fr": {
          "title": "Avant de partir",
          "body": "Éteignez les lumières, fermez les robinets, fermez et verrouillez portes et fenêtres, rendez la clé à la réception et laissez le logement rangé. Merci et bon séjour !"
        }
      }
    },
    {
      "id": "emergency",
      "text": {
        "en": {
          "title": "Emergency assistance",
          "body": "In an emergency, contact reception right away so staff can help."
        },
        "am": {
          "title": "አስቸኳይ እርዳታ",
          "body": "አስቸኳይ ሁኔታ ካለ ሰራተኞች እንዲረዱዎት ወዲያውኑ ሪሴፕሽንን ያነጋግሩ።"
        },
        "ar": {
          "title": "المساعدة في حالات الطوارئ",
          "body": "في حالة الطوارئ، اتصل بالاستقبال فورًا ليتمكن الفريق من مساعدتك."
        },
        "fr": {
          "title": "Assistance en cas d’urgence",
          "body": "En cas d’urgence, contactez immédiatement la réception afin que le personnel puisse vous aider."
        }
      }
    }
  ]
}
$guide$::jsonb), 'Guest portal branding and stay guide')
ON CONFLICT (key) DO UPDATE
SET value = settings.value || EXCLUDED.value, updated_at = now()
WHERE jsonb_typeof(settings.value) = 'object' AND NOT (settings.value ? 'stayGuide');
COMMIT;
SELECT jsonb_array_length(value->'stayGuide'->'sections') AS stay_guide_sections
FROM guestcare.settings WHERE key = 'portal_branding';
