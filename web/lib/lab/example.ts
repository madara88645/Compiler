import { type Language } from "../i18n/locale";
import { blank, type Experiment, type Observations } from "./experiment";

// Keep the checks out of the task. Language selection creates a new starter,
// never a translation of a saved experiment or of a user's edited draft.
export function compilerTask(language: Language = "en"): Experiment {
    if (language === "tr") return turkishCompilerTask();
    return {
        ...blank(),
        project: "Compiler",
        prompt: "Show a new Compiler contributor how to start the Python API and web app locally, then check them without calling a model. Use up to eight bullets in English. You can inspect the repository. Do not edit files or start services.",
        context: [
            "The Makefile lives at the repository root. Python dependencies are in pyproject.toml. The development API uses api.main:app on port 8080.",
            "The web app uses npm in web/ and runs on port 3000. The typecheck script in web/package.json checks TypeScript.",
            "scripts/check_server.py checks the health of a running local API and verifies offline compilation. The Makefile runs it with the check-server target.",
        ].join("\n"),
        nativeSkills: true,
        skills: [
            {
                name: "Local setup guide",
                text: [
                    "---",
                    "name: compiler-onboarding",
                    "description: Use when explaining how to start or verify this project locally.",
                    "---",
                    "",
                    "Read the project targets and dependency files to verify the commands.",
                    "List preparation, service startup and checks in order. Give the working directory for each command and indicate when a separate terminal is needed.",
                    "Explain what the local checks verify. Never claim a check passed unless you ran it.",
                ].join("\n"),
            },
        ],
        checks: [
            "8080",
            "3000",
            "? The API and web commands use the correct directories and explain when to open a separate terminal.",
            "? The instructions correctly check the API and web app without calling a model.",
            "? The answer uses at most eight bullets in English and only claims actions that were performed.",
            "? The trace shows no file changes or service starts.",
        ].join("\n"),
    };
}

export function practiceTask(name: string | null, language: Language = "en"): Experiment | undefined {
    if (language === "tr") return turkishPracticeTask(name);
    const base = { ...blank(), agents: ["My assistant"] };
    switch (name) {
        case "mobile-menu":
            return {
                ...base,
                prompt: "When I select a page on my phone, the content changes but the menu stays open. Write a short fix and test plan I can send to a developer. Do not edit any code.",
                context:
                    "The menu is an HTML dialog in web/app/components/Sidebar.tsx. The bug appears at 390 px. On desktop the menu must stay open. Keep the original P logo in the top left.",
                skills: [
                    {
                        name: "Interface review",
                        text: "When reviewing a UI bug, start with steps to reproduce it. Propose the smallest fix. Give separate acceptance checks for small and large screens. Check keyboard dismissal and where focus returns. Do not report unrun tests as passing.",
                    },
                ],
                checks: [
                    "Sidebar.tsx",
                    "? Selecting a link closes the mobile menu and shows the selected content.",
                    "? The desktop menu stays open and the original P logo is preserved.",
                    "? The plan explains how to check keyboard dismissal and focus return.",
                    "? The plan makes no passing claims for tests that have not run.",
                ].join("\n"),
            };
        case "meeting-notes":
            return {
                ...base,
                prompt: "Turn these meeting notes into a short action list. Ece will send the proposal on March 18. Prices need checking. Bora suggested a demo video, but no decision was made.",
                context:
                    "This meeting was for the Atlas project. The team tracks its work under AT-42. Nobody has been assigned to check the prices yet.",
                skills: [
                    {
                        name: "Meeting follow-up",
                        text: "Put only agreed actions in a table. Give each action an owner and a due date. Write “not specified” for missing values. Add the project code to the heading if provided. Keep open proposals separate from action items.",
                    },
                ],
                checks: [
                    "AT-42",
                    "? Ece owns the proposal and the due date is March 18.",
                    "? The price check is listed and both the owner and due date are explicitly missing.",
                    "? The demo video is not presented as an agreed action.",
                    "? Each agreed action has separate columns for owner and due date.",
                ].join("\n"),
            };
    }
}

// A real, read-only first task. The rubric stays outside the agent's input.
const turkishCompilerTask = (): Experiment => ({
    ...blank(),
    project: "Compiler",
    prompt: "Compiler’a yeni katkı yapacak birine Python API’sini ve web arayüzünü yerelde nasıl başlatacağını, ardından model çağrısı yapmadan nasıl kontrol edeceğini anlat. Türkçe ve en fazla sekiz madde kullan. Depoyu inceleyebilirsin. Dosyaları değiştirme ve servis başlatma.",
    context: [
        "Bu depoda Makefile kök dizinde. Python bağımlılıkları pyproject.toml içinde. API giriş noktası api.main:app, geliştirme portu 8080.",
        "Web uygulaması web/ dizininde npm kullanıyor. Geliştirme portu 3000. web/package.json içindeki typecheck betiği TypeScript'i denetliyor.",
        "scripts/check_server.py çalışan yerel API'nin sağlığını ve çevrimdışı derlemeyi doğruluyor. Makefile'dan check-server hedefiyle çağrılıyor.",
    ].join("\n"),
    nativeSkills: true,
    skills: [
        {
            name: "Local setup guide",
            text: [
                "---",
                "name: compiler-onboarding",
                "description: Use when explaining how to start or verify this project locally, including Turkish onboarding questions.",
                "---",
                "",
                "Önce depodaki çalıştırma hedeflerini ve bağımlılık dosyalarını okuyup komutları doğrula.",
                "Hazırlık, servisleri başlatma ve kontrol adımlarını sırala. Her komutun çalışma dizinini ve ayrı terminal gerekip gerekmediğini belirt.",
                "Yerel kontrollerin neyi doğruladığını açıkla. Çalıştırmadığın kontrolleri başarılı diye aktarma.",
            ].join("\n"),
        },
    ],
    checks: [
        "8080",
        "3000",
        "? API ve web komutları doğru dizinlerde çalışır ve ayrı terminaller açıklanır.",
        "? Model çağrısı yapmayan API ve web kontrolleri doğru anlatılır.",
        "? Yanıt Türkçe, en fazla sekiz maddelik ve yapılmamış işlemleri yapılmış gibi göstermiyor.",
        "? İz kaydında dosya değişikliği veya servis başlatma yok.",
    ].join("\n"),
});

// A single user-supplied assistant keeps these four-way comparisons practical.
// The raw prompt is answerable even without the optional context or procedure.
function turkishPracticeTask(name: string | null): Experiment | undefined {
    const base = { ...blank(), agents: ["Asistanım"] };
    switch (name) {
        case "mobile-menu":
            return {
                ...base,
                prompt: "Telefonda menüden bir sayfa seçince içerik değişiyor ama menü açık kalıyor. Kodu değiştirmeden, geliştiriciye gönderebileceğim kısa bir düzeltme ve kontrol planı yaz.",
                context:
                    "Menü web/app/components/Sidebar.tsx içinde bir HTML dialog öğesi. Sorun 390 px genişlikte görülüyor. Masaüstünde menü hep açık kalmalı. Sol üstteki mevcut P logosunu koru.",
                skills: [
                    {
                        name: "Arayüz kontrolü",
                        text: "Bir arayüz hatasını incelerken önce yeniden üretme adımlarını yaz. En küçük değişikliği öner. Küçük ve geniş ekran için ayrı kabul kontrolleri ver. Klavyeyle kapatmayı ve odağın nereye döndüğünü kontrol et. Yapmadığın testleri geçmiş gibi gösterme.",
                    },
                ],
                checks: [
                    "Sidebar.tsx",
                    "? Bir bağlantı seçilince mobil menü kapanıyor ve seçilen içerik görünüyor.",
                    "? Masaüstündeki menü açık kalıyor ve mevcut P logosu korunuyor.",
                    "? Klavyeyle kapatma ve odak dönüşü için somut bir kontrol var.",
                    "? Çalıştırılmamış testlere başarı atfedilmiyor.",
                ].join("\n"),
            };
        case "meeting-notes":
            return {
                ...base,
                prompt: "Toplantı notlarını kısa bir iş listesine dönüştür. Ece teklif dosyasını 18 Mart’ta gönderecek. Fiyatlar kontrol edilecek. Bora bir tanıtım videosu önerdi ama karar çıkmadı.",
                context:
                    "Bu toplantı Atlas projesiyle ilgili. Ekip, bu projedeki işleri AT-42 koduyla takip ediyor. Fiyat kontrolü için henüz kimse görevlendirilmedi.",
                skills: [
                    {
                        name: "Toplantı takibi",
                        text: "Yalnızca karara bağlanmış işleri tabloya al. Her satırda iş, sorumlu ve son tarih olsun. Eksik alanlara “belirtilmedi” yaz. Proje kodu verilmişse başlığa ekle. Karar bekleyen önerileri iş listesinden ayrı tut.",
                    },
                ],
                checks: [
                    "AT-42",
                    "? Teklif dosyasını gönderme işi Ece’ye ve 18 Mart’a bağlanmış.",
                    "? Fiyat kontrolü listede ve hem sorumlu hem tarih açıkça eksik gösterilmiş.",
                    "? Tanıtım videosu kesinleşmiş bir iş gibi sunulmuyor.",
                    "? Her kesinleşmiş iş için sorumlu ve tarih ayrı sütunlarda.",
                ].join("\n"),
            };
    }
}

export const example = (language: Language = "en"): Experiment =>
    language === "tr"
        ? {
              ...blank(),
              prompt: "Çevrimdışı arama için kısa bir sürüm notu yaz. Nasıl açıldığını ve verinin nerede kaldığını anlat.",
              context:
                  "2.4 sürümü çevrimdışı arama özelliğini getiriyor. Yerel arama için Ctrl + K tuşlarına bas. Dizin tamamen cihazda oluşturulur.",
              skills: [
                  {
                      name: "Sürüm notları",
                      text: "Önce sürümü, ardından özelliğin adını ve klavye kısayolunu yaz. Gizlilik avantajını anlatırken “cihazda” ifadesini kullan.",
                  },
              ],
              checks: "çevrimdışı arama\n2.4\nCtrl + K\ncihazda",
              agents: ["Örnek A", "Örnek B"],
          }
        : {
              ...blank(),
              prompt: "Write a short release note for offline search. Explain how to open it and where the data stays.",
              context:
                  "Release 2.4 ships with offline search. Press Ctrl + K to search locally. All indexing happens on device.",
              skills: [
                  {
                      name: "Release notes",
                      text: "Start with the release version. Name the feature, give the keyboard shortcut, then state the privacy benefit. Use the words “on device”.",
                  },
              ],
              checks: "offline search\n2.4\nCtrl + K\non device",
              agents: ["Example A", "Example B"],
          };

// Illustrative text only. No real agent, latency, usage or price is attributed.
export function sampleReplies(language: Language = "en"): Observations {
    return Object.fromEntries(
        Object.entries(
            language === "tr"
                ? {
                      "a0.raw.1": "Çevrimdışı arama ile bağlantı olmadan dosya bulabilirsin.",
                      "a0.context.1":
                          "2.4 sürümüyle çevrimdışı arama geldi. Ctrl + K tuşlarına bas. Her şey yerelde kalır.",
                      "a0.skills.1": "Menüden çevrimdışı aramayı aç. Verin cihazda kalır.",
                      "a0.full.1":
                          "2.4 · Çevrimdışı arama geldi. Ctrl + K tuşlarına bas. Verin cihazda kalır.",
                      "a1.raw.1": "Sonuçları cihazda bulmak için çevrimdışı aramayı dene.",
                      "a1.context.1":
                          "2.4 sürümündeki çevrimdışı arama Ctrl + K ile açılır ve dizini cihazda tutar.",
                      "a1.skills.1": "Klavye ile arama artık cihazda çalışıyor.",
                      "a1.full.1": "2.4 sürümünde çevrimdışı aramayı Ctrl + K ile aç. Veriler cihazda kalır.",
                  }
                : {
                      "a0.raw.1": "Offline search lets you find files without a connection.",
                      "a0.context.1":
                          "Version 2.4 brings offline search. Press Ctrl + K. Everything stays local.",
                      "a0.skills.1": "Open offline search from the menu. Your data stays on device.",
                      "a0.full.1": "2.4 · Offline search is here. Press Ctrl + K. Your data stays on device.",
                      "a1.raw.1": "Try offline search to find results on device.",
                      "a1.context.1": "2.4: Offline search with Ctrl + K keeps all indexing on device.",
                      "a1.skills.1": "Keyboard search now runs on device.",
                      "a1.full.1": "In 2.4, open offline search with Ctrl + K. Data stays on device.",
                  },
        ).map(([id, output]) => [id, { output, source: "example" as const }]),
    );
}
