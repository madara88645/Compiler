import { blank, type Experiment, type Observations } from "./experiment";

// A real, read-only first task. The rubric stays outside the agent's input.
export const compilerTask = (): Experiment => ({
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

export const example = (): Experiment => ({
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
});

// Illustrative text only. No real agent, latency, usage or price is attributed.
export function sampleReplies(): Observations {
    return Object.fromEntries(
        Object.entries({
            "a0.raw.1": "Offline search lets you find files without a connection.",
            "a0.context.1": "Version 2.4 brings offline search. Press Ctrl + K. Everything stays local.",
            "a0.skills.1": "Open offline search from the menu. Your data stays on device.",
            "a0.full.1": "2.4 · Offline search is here. Press Ctrl + K. Your data stays on device.",
            "a1.raw.1": "Try offline search to find results on device.",
            "a1.context.1": "2.4: Offline search with Ctrl + K keeps all indexing on device.",
            "a1.skills.1": "Keyboard search now runs on device.",
            "a1.full.1": "In 2.4, open offline search with Ctrl + K. Data stays on device.",
        }).map(([id, output]) => [id, { output, source: "example" as const }]),
    );
}
