-- Add eight guest languages to the existing Stadium Apartments stay guide.
-- No rows created, no access changes. Preserve all existing settings, custom content,
-- translations, fee mappings and notes. Skip English sections changed by staff.
BEGIN;
-- Serialize with other updates to this settings row.
SELECT key FROM guestcare.settings WHERE key = 'portal_branding' FOR UPDATE;
WITH translations AS (
  SELECT $languages$
{
  "arrival": {
    "en": {
      "title": "Check-in & check-out",
      "body": "Check-in from 3:00 PM. Check-out by 11:00 AM. Ask reception or building staff in advance if you need a different time."
    },
    "zh-CN": {
      "title": "入住与退房",
      "body": "入住时间为下午3:00起，退房时间为上午11:00前。如需调整时间，请提前联系前台或楼宇工作人员。"
    },
    "es": {
      "title": "Entrada y salida",
      "body": "Entrada a partir de las 15:00. Salida antes de las 11:00. Si necesitas otro horario, consulta con recepción o el personal del edificio con antelación."
    },
    "de": {
      "title": "Check-in und Check-out",
      "body": "Check-in ab 15:00 Uhr. Check-out bis 11:00 Uhr. Bitte stimmen Sie andere Zeiten vorab mit der Rezeption oder dem Gebäudepersonal ab."
    },
    "ru": {
      "title": "Заезд и выезд",
      "body": "Заезд с 15:00. Выезд до 11:00. Если вам нужно другое время, заранее обратитесь на ресепшен или к персоналу здания."
    },
    "pt": {
      "title": "Check-in e check-out",
      "body": "Check-in a partir das 15h. Check-out até as 11h. Se precisar de outro horário, consulte a recepção ou a equipe do prédio com antecedência."
    },
    "tr": {
      "title": "Giriş ve çıkış",
      "body": "Giriş saat 15.00'ten itibaren, çıkış saat 11.00'e kadardır. Farklı bir saat gerekiyorsa resepsiyon veya bina personeline önceden danışın."
    },
    "hi": {
      "title": "चेक-इन और चेक-आउट",
      "body": "चेक-इन दोपहर 3:00 बजे से। चेक-आउट सुबह 11:00 बजे तक। यदि कोई अन्य समय चाहिए तो पहले से रिसेप्शन या भवन के कर्मचारियों से पूछें।"
    },
    "ja": {
      "title": "チェックイン・チェックアウト",
      "body": "チェックインは午後3時から、チェックアウトは午前11時までです。時間の変更をご希望の場合は、事前にフロントまたは建物のスタッフにご相談ください。"
    }
  },
  "quiet": {
    "en": {
      "title": "Quiet hours: 11 PM – 7 AM",
      "body": "Keep noise down between 11:00 PM and 7:00 AM and be considerate of other guests and neighbours at all times."
    },
    "zh-CN": {
      "title": "安静时间：晚上11点至早上7点",
      "body": "请在晚上11:00至早上7:00期间保持安静，并始终体谅其他住客和邻居。"
    },
    "es": {
      "title": "Horas de silencio: 23:00–7:00",
      "body": "Mantén el ruido al mínimo entre las 23:00 y las 7:00 y respeta a los demás huéspedes y vecinos en todo momento."
    },
    "de": {
      "title": "Ruhezeiten: 23–7 Uhr",
      "body": "Bitte halten Sie den Lärm zwischen 23:00 und 7:00 Uhr gering und nehmen Sie jederzeit Rücksicht auf andere Gäste und Nachbarn."
    },
    "ru": {
      "title": "Часы тишины: 23:00–7:00",
      "body": "Соблюдайте тишину с 23:00 до 7:00 и всегда уважайте других гостей и соседей."
    },
    "pt": {
      "title": "Horário de silêncio: 23h–7h",
      "body": "Mantenha o ruído baixo entre 23h e 7h e respeite os demais hóspedes e vizinhos em todos os momentos."
    },
    "tr": {
      "title": "Sessizlik saatleri: 23.00–07.00",
      "body": "23.00 ile 07.00 arasında gürültüyü azaltın; diğer misafirlere ve komşulara her zaman saygılı olun."
    },
    "hi": {
      "title": "शांति का समय: रात 11 बजे – सुबह 7 बजे",
      "body": "रात 11:00 बजे से सुबह 7:00 बजे तक शोर कम रखें और हर समय अन्य अतिथियों और पड़ोसियों का ध्यान रखें।"
    },
    "ja": {
      "title": "静粛時間：午後11時～午前7時",
      "body": "午後11時から午前7時までは音を控え、常に他の宿泊者や近隣の方にご配慮ください。"
    }
  },
  "smoking": {
    "en": {
      "title": "No smoking or vaping inside",
      "body": "Smoking and vaping are not allowed inside the unit. Use the balcony with the doors closed, or go outside the building."
    },
    "zh-CN": {
      "title": "室内禁止吸烟或使用电子烟",
      "body": "公寓室内禁止吸烟或使用电子烟。请在关闭通往阳台的门后于阳台吸烟，或前往楼外。"
    },
    "es": {
      "title": "Prohibido fumar o vapear dentro",
      "body": "No se permite fumar ni vapear dentro del apartamento. Usa el balcón con las puertas cerradas o sal del edificio."
    },
    "de": {
      "title": "Rauchen und Dampfen in Innenräumen verboten",
      "body": "Rauchen und Dampfen sind in der Wohnung nicht erlaubt. Nutzen Sie den Balkon bei geschlossenen Türen oder gehen Sie vor das Gebäude."
    },
    "ru": {
      "title": "Запрещено курить и использовать вейпы внутри",
      "body": "Курение и вейпинг в квартире запрещены. Воспользуйтесь балконом при закрытых дверях или выйдите из здания."
    },
    "pt": {
      "title": "Proibido fumar ou vaporizar dentro",
      "body": "Não é permitido fumar nem usar cigarros eletrônicos dentro do apartamento. Use a varanda com as portas fechadas ou vá para fora do prédio."
    },
    "tr": {
      "title": "İçeride sigara ve elektronik sigara yasaktır",
      "body": "Daire içinde sigara ve elektronik sigara kullanımı yasaktır. Kapılar kapalıyken balkonu kullanın veya bina dışına çıkın."
    },
    "hi": {
      "title": "अंदर धूम्रपान या वेपिंग वर्जित",
      "body": "अपार्टमेंट के अंदर धूम्रपान और वेपिंग की अनुमति नहीं है। दरवाज़े बंद करके बालकनी में जाएँ या भवन के बाहर जाएँ।"
    },
    "ja": {
      "title": "室内は喫煙・電子タバコ禁止",
      "body": "室内での喫煙や電子タバコの使用は禁止です。ドアを閉めてバルコニーをご利用いただくか、建物の外に出てください。"
    }
  },
  "pets": {
    "en": {
      "title": "No pets",
      "body": "Pets are not allowed in the units. Service animals are welcome."
    },
    "zh-CN": {
      "title": "禁止携带宠物",
      "body": "公寓内不得携带宠物。欢迎辅助动物。"
    },
    "es": {
      "title": "No se admiten mascotas",
      "body": "No se permiten mascotas en los apartamentos. Se admiten animales de asistencia."
    },
    "de": {
      "title": "Keine Haustiere",
      "body": "Haustiere sind in den Wohnungen nicht erlaubt. Assistenztiere sind willkommen."
    },
    "ru": {
      "title": "Без домашних животных",
      "body": "Домашние животные в квартирах запрещены. Животные-помощники допускаются."
    },
    "pt": {
      "title": "Não são permitidos animais de estimação",
      "body": "Animais de estimação não são permitidos nos apartamentos. Animais de assistência são bem-vindos."
    },
    "tr": {
      "title": "Evcil hayvan yasaktır",
      "body": "Dairelerde evcil hayvanlara izin verilmez. Yardımcı hayvanlar kabul edilir."
    },
    "hi": {
      "title": "पालतू जानवरों की अनुमति नहीं",
      "body": "अपार्टमेंट में पालतू जानवरों की अनुमति नहीं है। सहायक सेवा पशुओं का स्वागत है।"
    },
    "ja": {
      "title": "ペット不可",
      "body": "室内へのペットの同伴はできません。補助動物は歓迎します。"
    }
  },
  "guests": {
    "en": {
      "title": "Registered guests & extra guest fees",
      "body": "Only guests on the booking may stay overnight: maximum 4 in a 2-bedroom unit and 6 in a 3-bedroom unit, including infants. Extra overnight guests must be approved and registered at reception. Extra guests after 4: $10/person/night (1,600 ETB). Day visitors must sign in at reception."
    },
    "zh-CN": {
      "title": "登记住客与额外住客费用",
      "body": "仅预订名单上的住客可过夜：两居室最多4人，三居室最多6人（含婴儿）。额外过夜住客须获批准并在前台登记。超过4人的额外住客：每人每晚10美元（1,600 ETB）。日间访客须在前台签到。"
    },
    "es": {
      "title": "Huéspedes registrados y tarifas por huéspedes adicionales",
      "body": "Solo los huéspedes de la reserva pueden pasar la noche: máximo 4 en un apartamento de 2 dormitorios y 6 en uno de 3 dormitorios, incluidos los bebés. Los huéspedes adicionales deben ser aprobados y registrados en recepción. Huéspedes adicionales a partir del quinto: $10 por persona/noche (1,600 ETB). Las visitas diurnas deben registrarse en recepción."
    },
    "de": {
      "title": "Registrierte Gäste und Gebühren für zusätzliche Gäste",
      "body": "Nur gebuchte Gäste dürfen übernachten: maximal 4 in einer Wohnung mit 2 Schlafzimmern und 6 in einer Wohnung mit 3 Schlafzimmern, einschließlich Säuglingen. Zusätzliche Übernachtungsgäste müssen genehmigt und an der Rezeption registriert werden. Ab dem fünften Gast: $10 pro Person/Nacht (1,600 ETB). Tagesbesucher müssen sich an der Rezeption anmelden."
    },
    "ru": {
      "title": "Зарегистрированные гости и плата за дополнительных гостей",
      "body": "Ночевать могут только гости из бронирования: максимум 4 в квартире с 2 спальнями и 6 в квартире с 3 спальнями, включая младенцев. Дополнительных гостей на ночь необходимо согласовать и зарегистрировать на ресепшене. За каждого гостя сверх четырёх: $10 за человека в сутки (1,600 ETB). Дневные посетители должны зарегистрироваться на ресепшене."
    },
    "pt": {
      "title": "Hóspedes registrados e taxas por hóspedes extras",
      "body": "Somente hóspedes da reserva podem pernoitar: máximo de 4 em apartamento de 2 quartos e 6 em apartamento de 3 quartos, incluindo bebês. Hóspedes extras que pernoitem devem ser aprovados e registrados na recepção. Acima de 4 hóspedes: $10 por pessoa/noite (1,600 ETB) para cada hóspede extra. Visitantes diurnos devem se registrar na recepção."
    },
    "tr": {
      "title": "Kayıtlı misafirler ve ek misafir ücretleri",
      "body": "Yalnızca rezervasyondaki misafirler gece kalabilir: 2 yatak odalı dairede en fazla 4, 3 yatak odalı dairede en fazla 6 kişi (bebekler dahil). Gece kalacak ek misafirler onaylanmalı ve resepsiyonda kaydedilmelidir. 4 kişiden sonraki her ek misafir: kişi başı/gece $10 (1,600 ETB). Gündüz ziyaretçileri resepsiyonda kayıt yaptırmalıdır."
    },
    "hi": {
      "title": "पंजीकृत अतिथि और अतिरिक्त अतिथि शुल्क",
      "body": "केवल बुकिंग में शामिल अतिथि रात रुक सकते हैं: 2-बेडरूम अपार्टमेंट में अधिकतम 4 और 3-बेडरूम में 6, शिशुओं सहित। अतिरिक्त रात्रि अतिथियों की स्वीकृति और रिसेप्शन पर पंजीकरण आवश्यक है। 4 से अधिक प्रत्येक अतिरिक्त अतिथि: $10 प्रति व्यक्ति/रात (1,600 ETB)। दिन के आगंतुक रिसेप्शन पर हस्ताक्षर करें।"
    },
    "ja": {
      "title": "登録済み宿泊者と追加宿泊者料金",
      "body": "宿泊できるのは予約に登録された方のみです。2ベッドルームは最大4名、3ベッドルームは最大6名（乳児を含む）。追加の宿泊者はフロントで承認・登録が必要です。5人目以降の追加宿泊者は1名1泊10ドル（1,600 ETB）。日中の訪問者もフロントで受付をしてください。"
    }
  },
  "shared": {
    "en": {
      "title": "Respect shared spaces",
      "body": "Keep hallways, stairs and other shared areas clean, tidy and clear. Be considerate of other guests and neighbours."
    },
    "zh-CN": {
      "title": "爱护公共区域",
      "body": "请保持走廊、楼梯及其他公共区域干净、整洁、畅通，并体谅其他住客及邻居。"
    },
    "es": {
      "title": "Respeta los espacios comunes",
      "body": "Mantén los pasillos, escaleras y demás espacios comunes limpios, ordenados y despejados. Respeta a los demás huéspedes y vecinos."
    },
    "de": {
      "title": "Gemeinschaftsbereiche respektieren",
      "body": "Halten Sie Flure, Treppen und andere Gemeinschaftsbereiche sauber, ordentlich und frei. Nehmen Sie Rücksicht auf andere Gäste und Nachbarn."
    },
    "ru": {
      "title": "Уважайте общие пространства",
      "body": "Поддерживайте чистоту и порядок в коридорах, на лестницах и в других общих зонах. Не загромождайте их. Уважайте других гостей и соседей."
    },
    "pt": {
      "title": "Respeite os espaços compartilhados",
      "body": "Mantenha corredores, escadas e outras áreas comuns limpos, organizados e desobstruídos. Respeite os demais hóspedes e vizinhos."
    },
    "tr": {
      "title": "Ortak alanlara saygı gösterin",
      "body": "Koridorları, merdivenleri ve diğer ortak alanları temiz, düzenli ve açık tutun. Diğer misafirlere ve komşulara saygılı olun."
    },
    "hi": {
      "title": "साझा स्थानों का सम्मान करें",
      "body": "गलियारों, सीढ़ियों और अन्य साझा क्षेत्रों को साफ़, व्यवस्थित और खाली रखें। अन्य अतिथियों और पड़ोसियों का ध्यान रखें।"
    },
    "ja": {
      "title": "共用スペースへの配慮",
      "body": "廊下、階段、その他の共用部は清潔に整え、通行の妨げになる物を置かないでください。他の宿泊者や近隣の方にご配慮ください。"
    }
  },
  "care": {
    "en": {
      "title": "Look after your unit",
      "body": "Keep the kitchen and bathroom tidy, turn off lights and taps when you go out, and place rubbish in the bins provided."
    },
    "zh-CN": {
      "title": "爱护您的公寓",
      "body": "保持厨房及浴室整洁。外出时关灯、关水龙头，并将垃圾放入指定垃圾桶。"
    },
    "es": {
      "title": "Cuida tu apartamento",
      "body": "Mantén la cocina y el baño ordenados, apaga las luces y cierra los grifos al salir, y deposita la basura en los contenedores previstos."
    },
    "de": {
      "title": "Pflegen Sie Ihr Apartment",
      "body": "Halten Sie Küche und Bad ordentlich, schalten Sie beim Verlassen das Licht aus, drehen Sie Wasserhähne zu und entsorgen Sie Abfall in den bereitgestellten Behältern."
    },
    "ru": {
      "title": "Берегите квартиру",
      "body": "Поддерживайте порядок на кухне и в ванной, выключайте свет и закрывайте краны при уходе, выбрасывайте мусор в предусмотренные контейнеры."
    },
    "pt": {
      "title": "Cuide do seu apartamento",
      "body": "Mantenha a cozinha e o banheiro arrumados, apague as luzes e feche as torneiras ao sair e coloque o lixo nas lixeiras fornecidas."
    },
    "tr": {
      "title": "Dairenize özen gösterin",
      "body": "Mutfak ve banyoyu düzenli tutun, dışarı çıkarken ışıkları ve muslukları kapatın, çöpleri sağlanan kutulara atın."
    },
    "hi": {
      "title": "अपने अपार्टमेंट की देखभाल करें",
      "body": "रसोई और बाथरूम व्यवस्थित रखें, बाहर जाते समय लाइट और नल बंद करें और कचरा निर्धारित डिब्बों में डालें।"
    },
    "ja": {
      "title": "お部屋を大切に",
      "body": "キッチンと浴室をきれいに保ち、外出時は照明を消し、水道の蛇口を閉めてください。ごみは備え付けのごみ箱に入れてください。"
    }
  },
  "electricity": {
    "en": {
      "title": "Electricity",
      "body": "Avoid using multiple high-power appliances at the same time. If the electricity goes out, contact reception for assistance."
    },
    "zh-CN": {
      "title": "用电",
      "body": "请避免同时使用多个大功率电器。如遇停电，请联系前台协助。"
    },
    "es": {
      "title": "Electricidad",
      "body": "Evita utilizar varios aparatos de alta potencia al mismo tiempo. Si se corta la electricidad, contacta con recepción."
    },
    "de": {
      "title": "Strom",
      "body": "Vermeiden Sie die gleichzeitige Nutzung mehrerer Geräte mit hoher Leistung. Bei Stromausfall wenden Sie sich bitte an die Rezeption."
    },
    "ru": {
      "title": "Электричество",
      "body": "Не используйте одновременно несколько мощных электроприборов. При отключении электричества обратитесь на ресепшен."
    },
    "pt": {
      "title": "Eletricidade",
      "body": "Evite utilizar vários aparelhos de alta potência ao mesmo tempo. Se faltar energia, entre em contato com a recepção."
    },
    "tr": {
      "title": "Elektrik",
      "body": "Birden fazla yüksek güçlü elektrikli cihazı aynı anda kullanmaktan kaçının. Elektrik kesilirse yardım için resepsiyona başvurun."
    },
    "hi": {
      "title": "बिजली",
      "body": "एक साथ कई अधिक बिजली खपत वाले उपकरणों का उपयोग करने से बचें। बिजली चली जाए तो सहायता के लिए रिसेप्शन से संपर्क करें।"
    },
    "ja": {
      "title": "電気のご利用",
      "body": "消費電力の大きい機器を同時に複数使用しないようにしてください。停電の場合はフロントにご連絡ください。"
    }
  },
  "safety": {
    "en": {
      "title": "Safety first",
      "body": "Burning charcoal, incense or other open-flame materials is prohibited inside apartments and shared building areas. Do not cover or disconnect smoke and carbon monoxide alarms. Security cameras are located in exterior and common areas only."
    },
    "zh-CN": {
      "title": "安全第一",
      "body": "公寓内及楼宇公共区域禁止燃烧木炭、熏香或其他明火物品。请勿遮盖或断开烟雾及一氧化碳报警器。监控摄像头仅位于室外及公共区域。"
    },
    "es": {
      "title": "La seguridad es lo primero",
      "body": "Está prohibido quemar carbón, incienso u otros materiales con llama abierta dentro de los apartamentos y zonas comunes. No cubras ni desconectes los detectores de humo y monóxido de carbono. Las cámaras de seguridad están únicamente en zonas exteriores y comunes."
    },
    "de": {
      "title": "Sicherheit geht vor",
      "body": "Das Verbrennen von Holzkohle, Räucherwerk oder anderen Materialien mit offener Flamme ist in Apartments und Gemeinschaftsbereichen verboten. Rauch- und Kohlenmonoxidmelder dürfen nicht abgedeckt oder getrennt werden. Sicherheitskameras befinden sich nur im Außenbereich und in Gemeinschaftsbereichen."
    },
    "ru": {
      "title": "Безопасность прежде всего",
      "body": "Запрещено сжигать уголь, благовония или другие материалы с открытым огнём в квартирах и общих зонах здания. Не закрывайте и не отключайте датчики дыма и угарного газа. Камеры наблюдения установлены только снаружи и в общих зонах."
    },
    "pt": {
      "title": "Segurança em primeiro lugar",
      "body": "É proibido queimar carvão, incenso ou outros materiais com chamas abertas nos apartamentos e áreas comuns do prédio. Não cubra nem desconecte os alarmes de fumaça e monóxido de carbono. Câmeras de segurança estão apenas nas áreas externas e comuns."
    },
    "tr": {
      "title": "Önce güvenlik",
      "body": "Dairelerde ve binanın ortak alanlarında kömür, tütsü veya diğer açık alevli malzemelerin yakılması yasaktır. Duman ve karbonmonoksit alarmlarını kapatmayın veya bağlantılarını kesmeyin. Güvenlik kameraları yalnızca dış alanlarda ve ortak alanlardadır."
    },
    "hi": {
      "title": "सुरक्षा पहले",
      "body": "अपार्टमेंट और भवन के साझा क्षेत्रों में कोयला, अगरबत्ती या अन्य खुली लौ वाली सामग्री जलाना निषिद्ध है। धुएँ और कार्बन मोनोऑक्साइड के अलार्म को न ढकें या उनका कनेक्शन न हटाएँ। सुरक्षा कैमरे केवल बाहरी और साझा क्षेत्रों में हैं।"
    },
    "ja": {
      "title": "安全を最優先に",
      "body": "室内および建物の共用部で、炭、お香、その他裸火を伴う物を燃やすことは禁止です。煙・一酸化炭素警報器を覆ったり、取り外したりしないでください。防犯カメラは屋外と共用部にのみ設置されています。"
    }
  },
  "housekeeping": {
    "en": {
      "title": "Housekeeping, laundry & extra beds",
      "body": "Included: housekeeping twice per week; 2 laundry loads per week (5 kg each).\nExtra laundry load: $10 (1,600 ETB) per load.\nExtra housekeeping: $6 (1,000 ETB) per service.\nExtra bed on request: $10/night (1,600 ETB)."
    },
    "zh-CN": {
      "title": "客房清洁、洗衣及加床",
      "body": "包含：每周2次客房清洁；每周2次洗衣（每次5公斤）。\n额外洗衣：每次10美元（1,600 ETB）。\n额外清洁：每次6美元（1,000 ETB）。\n按需加床：每晚10美元（1,600 ETB）。"
    },
    "es": {
      "title": "Limpieza, lavandería y camas adicionales",
      "body": "Incluido: limpieza dos veces por semana; 2 cargas de ropa por semana (5 kg cada una).\nCarga adicional: $10 (1,600 ETB) por carga.\nLimpieza adicional: $6 (1,000 ETB) por servicio.\nCama adicional bajo petición: $10/noche (1,600 ETB)."
    },
    "de": {
      "title": "Reinigung, Wäsche und Zusatzbetten",
      "body": "Inklusive: Reinigung zweimal pro Woche; 2 Wäscheladungen pro Woche (je 5 kg).\nZusätzliche Wäscheladung: $10 (1,600 ETB) pro Ladung.\nZusätzliche Reinigung: $6 (1,000 ETB) pro Service.\nZusatzbett auf Anfrage: $10/Nacht (1,600 ETB)."
    },
    "ru": {
      "title": "Уборка, стирка и дополнительные кровати",
      "body": "Включено: уборка дважды в неделю; 2 загрузки стирки в неделю (по 5 кг).\nДополнительная стирка: $10 (1,600 ETB) за загрузку.\nДополнительная уборка: $6 (1,000 ETB) за услугу.\nДополнительная кровать по запросу: $10 за ночь (1,600 ETB)."
    },
    "pt": {
      "title": "Limpeza, lavanderia e camas extras",
      "body": "Incluído: limpeza duas vezes por semana; 2 cargas de roupa por semana (5 kg cada).\nCarga extra: $10 (1,600 ETB) por carga.\nLimpeza extra: $6 (1,000 ETB) por serviço.\nCama extra mediante solicitação: $10/noite (1,600 ETB)."
    },
    "tr": {
      "title": "Temizlik, çamaşır ve ek yataklar",
      "body": "Dahil: Haftada iki kez temizlik; haftada 2 makine çamaşır (her biri 5 kg).\nEk çamaşır: makine başına $10 (1,600 ETB).\nEk temizlik: hizmet başına $6 (1,000 ETB).\nTalep üzerine ek yatak: gecelik $10 (1,600 ETB)."
    },
    "hi": {
      "title": "हाउसकीपिंग, कपड़े धुलाई और अतिरिक्त बिस्तर",
      "body": "शामिल: सप्ताह में दो बार हाउसकीपिंग; सप्ताह में 2 बार कपड़े धुलाई (प्रत्येक 5 kg)।\nअतिरिक्त धुलाई: $10 (1,600 ETB) प्रति लोड।\nअतिरिक्त हाउसकीपिंग: $6 (1,000 ETB) प्रति सेवा।\nअनुरोध पर अतिरिक्त बिस्तर: $10 प्रति रात (1,600 ETB)।"
    },
    "ja": {
      "title": "清掃・ランドリー・エキストラベッド",
      "body": "含まれるサービス：清掃は週2回、洗濯は週2回（1回5 kg）。\n追加の洗濯：1回10ドル（1,600 ETB）。\n追加の清掃：1回6ドル（1,000 ETB）。\nエキストラベッド（要リクエスト）：1泊10ドル（1,600 ETB）。"
    }
  },
  "keys": {
    "en": {
      "title": "Lock up & lost key cards",
      "body": "Lock doors and windows when you leave and at checkout. Keep your key safe. Lost key card replacement fee: $30 (5,000 ETB)."
    },
    "zh-CN": {
      "title": "锁门及遗失房卡",
      "body": "外出及退房时请锁好门窗，妥善保管钥匙。遗失房卡补办费：30美元（5,000 ETB）。"
    },
    "es": {
      "title": "Cerrar con llave y tarjetas extraviadas",
      "body": "Cierra puertas y ventanas al salir y al hacer el check-out. Guarda bien tu llave. Reposición de tarjeta extraviada: $30 (5,000 ETB)."
    },
    "de": {
      "title": "Abschließen und verlorene Schlüsselkarten",
      "body": "Schließen Sie Türen und Fenster beim Verlassen und beim Check-out ab. Bewahren Sie Ihren Schlüssel sicher auf. Ersatzgebühr bei Verlust der Schlüsselkarte: $30 (5,000 ETB)."
    },
    "ru": {
      "title": "Запирайте квартиру и берегите ключ-карту",
      "body": "Запирайте двери и окна при уходе и выезде. Берегите ключ. Замена потерянной ключ-карты: $30 (5,000 ETB)."
    },
    "pt": {
      "title": "Tranque e cuide do cartão-chave",
      "body": "Tranque as portas e janelas ao sair e no check-out. Guarde sua chave em segurança. Reposição de cartão-chave perdido: $30 (5,000 ETB)."
    },
    "tr": {
      "title": "Kilitleme ve kayıp anahtar kartları",
      "body": "Dışarı çıkarken ve çıkış işlemi sırasında kapıları ve pencereleri kilitleyin. Anahtarınızı güvenli tutun. Kayıp anahtar kartı yenileme ücreti: $30 (5,000 ETB)."
    },
    "hi": {
      "title": "ताला लगाएँ और खोए हुए की-कार्ड",
      "body": "बाहर जाते और चेक-आउट करते समय दरवाज़े और खिड़कियाँ बंद करके ताला लगाएँ। अपनी चाबी सुरक्षित रखें। खोए हुए की-कार्ड का प्रतिस्थापन शुल्क: $30 (5,000 ETB)।"
    },
    "ja": {
      "title": "施錠・カードキーの紛失",
      "body": "外出時とチェックアウト時には、ドアと窓を施錠してください。鍵は大切に保管してください。カードキー紛失時の再発行料：30ドル（5,000 ETB）。"
    }
  },
  "damage": {
    "en": {
      "title": "Report problems & damage",
      "body": "Tell reception or building staff promptly about anything damaged or not working. Damage is assessed during your stay: replacement cost (labour + materials) + 20% admin fee."
    },
    "zh-CN": {
      "title": "报告问题及损坏",
      "body": "如有物品损坏或无法使用，请及时告知前台或楼宇工作人员。损坏将在入住期间评估：更换费用（人工及材料）加收20%管理费。"
    },
    "es": {
      "title": "Comunica problemas y daños",
      "body": "Informa de inmediato a recepción o al personal del edificio de cualquier daño o fallo. Los daños se valoran durante tu estancia: coste de reposición (mano de obra + materiales) + 20% de gastos administrativos."
    },
    "de": {
      "title": "Probleme und Schäden melden",
      "body": "Melden Sie Schäden oder Funktionsstörungen umgehend der Rezeption oder dem Gebäudepersonal. Schäden werden während Ihres Aufenthalts bewertet: Ersatzkosten (Arbeitsaufwand + Material) + 20% Verwaltungsgebühr."
    },
    "ru": {
      "title": "Сообщайте о проблемах и ущербе",
      "body": "Незамедлительно сообщите на ресепшен или персоналу здания о повреждениях и неисправностях. Ущерб оценивается во время проживания: стоимость замены (работа + материалы) + 20% административного сбора."
    },
    "pt": {
      "title": "Comunique problemas e danos",
      "body": "Informe prontamente à recepção ou à equipe do prédio sobre itens danificados ou que não funcionam. Os danos são avaliados durante a estadia: custo de reposição (mão de obra + materiais) + taxa administrativa de 20%."
    },
    "tr": {
      "title": "Sorunları ve hasarları bildirin",
      "body": "Hasarlı veya çalışmayan her şeyi resepsiyona ya da bina personeline hemen bildirin. Hasar konaklamanız sırasında değerlendirilir: değiştirme maliyeti (işçilik + malzeme) + %20 idari ücret."
    },
    "hi": {
      "title": "समस्याओं और क्षति की सूचना दें",
      "body": "किसी भी खराब या क्षतिग्रस्त वस्तु की जानकारी शीघ्र रिसेप्शन या भवन के कर्मचारियों को दें। क्षति का आकलन आपके ठहराव के दौरान होता है: प्रतिस्थापन लागत (श्रम + सामग्री) + 20% प्रशासनिक शुल्क।"
    },
    "ja": {
      "title": "不具合・破損の報告",
      "body": "破損や不具合があれば、速やかにフロントまたは建物のスタッフにご連絡ください。破損は滞在中に査定され、交換費用（作業費＋材料費）に20%の事務手数料を加算します。"
    }
  },
  "departure": {
    "en": {
      "title": "Before you leave",
      "body": "Turn off lights and taps, close and lock windows and doors, return your key to reception, and leave the unit tidy. Thank you, and enjoy your stay!"
    },
    "zh-CN": {
      "title": "离开前",
      "body": "请关灯、关水龙头，关闭并锁好门窗，将钥匙交还前台，并保持公寓整洁。谢谢，祝您入住愉快！"
    },
    "es": {
      "title": "Antes de salir",
      "body": "Apaga luces y cierra grifos, cierra con llave ventanas y puertas, devuelve la llave a recepción y deja el apartamento ordenado. ¡Gracias y disfruta de tu estancia!"
    },
    "de": {
      "title": "Vor Ihrer Abreise",
      "body": "Schalten Sie das Licht aus, drehen Sie Wasserhähne zu, schließen und verriegeln Sie Fenster und Türen, geben Sie den Schlüssel an der Rezeption ab und hinterlassen Sie die Wohnung ordentlich. Vielen Dank und einen schönen Aufenthalt!"
    },
    "ru": {
      "title": "Перед отъездом",
      "body": "Выключите свет, закройте краны, закройте и заприте окна и двери, верните ключ на ресепшен и оставьте квартиру в порядке. Спасибо и приятного проживания!"
    },
    "pt": {
      "title": "Antes de sair",
      "body": "Apague as luzes e feche as torneiras, feche e tranque janelas e portas, devolva a chave à recepção e deixe o apartamento arrumado. Obrigado e aproveite sua estadia!"
    },
    "tr": {
      "title": "Ayrılmadan önce",
      "body": "Işıkları ve muslukları kapatın, pencere ve kapıları kapatıp kilitleyin, anahtarınızı resepsiyona iade edin ve daireyi düzenli bırakın. Teşekkür eder, iyi konaklamalar dileriz!"
    },
    "hi": {
      "title": "जाने से पहले",
      "body": "लाइट और नल बंद करें, खिड़कियाँ और दरवाज़े बंद करके ताला लगाएँ, चाबी रिसेप्शन पर लौटाएँ और अपार्टमेंट व्यवस्थित छोड़ें। धन्यवाद, आपका ठहराव सुखद हो!"
    },
    "ja": {
      "title": "お帰りの前に",
      "body": "照明と水道を止め、窓とドアを閉めて施錠し、鍵をフロントへご返却ください。お部屋を整えていただければ幸いです。ご協力ありがとうございます。どうぞご滞在をお楽しみください！"
    }
  },
  "emergency": {
    "en": {
      "title": "Emergency assistance",
      "body": "In an emergency, contact reception right away so staff can help."
    },
    "zh-CN": {
      "title": "紧急协助",
      "body": "如遇紧急情况，请立即联系前台，以便工作人员提供协助。"
    },
    "es": {
      "title": "Asistencia de emergencia",
      "body": "En caso de emergencia, contacta de inmediato con recepción para que el personal pueda ayudarte."
    },
    "de": {
      "title": "Hilfe im Notfall",
      "body": "Wenden Sie sich im Notfall sofort an die Rezeption, damit das Personal Ihnen helfen kann."
    },
    "ru": {
      "title": "Экстренная помощь",
      "body": "В экстренной ситуации сразу свяжитесь с ресепшеном, чтобы персонал мог помочь."
    },
    "pt": {
      "title": "Assistência de emergência",
      "body": "Em caso de emergência, contate imediatamente a recepção para que a equipe possa ajudar."
    },
    "tr": {
      "title": "Acil yardım",
      "body": "Acil durumda personelin yardımcı olabilmesi için hemen resepsiyonla iletişime geçin."
    },
    "hi": {
      "title": "आपातकालीन सहायता",
      "body": "आपात स्थिति में तुरंत रिसेप्शन से संपर्क करें ताकि कर्मचारी सहायता कर सकें।"
    },
    "ja": {
      "title": "緊急時のサポート",
      "body": "緊急時はすぐにフロントに連絡し、スタッフのサポートを受けてください。"
    }
  }
}
$languages$::jsonb AS content
), expanded AS (
  SELECT s.key,
    (SELECT jsonb_agg(
      CASE WHEN section->'text'->'en' = translations.content->(section->>'id')->'en'
        AND jsonb_typeof(section->'text') = 'object'
      THEN jsonb_set(section, '{text}', (section->'text') || COALESCE(
        (SELECT jsonb_object_agg(lang, entry)
         FROM jsonb_each(translations.content->(section->>'id')) AS t(lang, entry)
         WHERE lang <> 'en' AND NOT ((section->'text') ? lang)),
        '{}'::jsonb))
      ELSE section END ORDER BY ord)
     FROM jsonb_array_elements(s.value->'stayGuide'->'sections') WITH ORDINALITY AS elements(section, ord)) AS sections
  FROM guestcare.settings s CROSS JOIN translations
  WHERE s.key = 'portal_branding'
    AND jsonb_typeof(s.value->'stayGuide'->'sections') = 'array'
)
UPDATE guestcare.settings s
SET value = jsonb_set(s.value, '{stayGuide,sections}', expanded.sections),
    updated_at = now()
FROM expanded WHERE s.key = expanded.key AND expanded.sections IS NOT NULL
  AND expanded.sections IS DISTINCT FROM s.value->'stayGuide'->'sections';
COMMIT;

-- Read-only verification: how many guide sections contain each new language.
SELECT language, count(*) FILTER (WHERE section->'text' ? language) AS translated_sections
FROM guestcare.settings s
CROSS JOIN LATERAL jsonb_array_elements(
  CASE WHEN jsonb_typeof(s.value->'stayGuide'->'sections') = 'array'
    THEN s.value->'stayGuide'->'sections' ELSE '[]'::jsonb END
) AS section
CROSS JOIN unnest(ARRAY['zh-CN','es','de','ru','pt','tr','hi','ja']) AS language
WHERE s.key = 'portal_branding'
GROUP BY language ORDER BY language;
