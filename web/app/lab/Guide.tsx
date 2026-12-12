"use client";

import { useState } from "react";
import type { Language } from "@/lib/i18n/locale";
import { ArrowRight } from "lucide-react";
import { Modal } from "../components/Studio";

const steps = {
    en: [
        [
            "Choose one task",
            "Choose Compiler task to practice onboarding a new contributor, or start a new experiment. Use Prompt for the request, Context for project facts and Skills for reusable steps. To test how much context helps, try a shorter excerpt.",
        ],
        [
            "Define success first",
            "Enter one check per line. Plain text must appear. Start a line with ! for excluded text or ? for a manual check. Set the same checks for every variant. Keep expected answers out of the skill.",
        ],
        [
            "Record real agent work",
            "Choose Record outputs. Use a fresh session at the same commit with the same settings, tools and permissions. Paste the reply or import a single Codex JSONL or Claude Code JSON result. The Agents tab never launches an agent. Live models can incur charges.",
        ],
        [
            "Check what loaded",
            "With project skills enabled, download the kit under Trial files. Keep it outside the repository. Copy only the trial’s overlay into a clean project before opening the agent. Check the trace for actual skill use. Leave it unknown without evidence.",
        ],
        [
            "Review the differences",
            "Paste the output, mark each manual check and repeat. Select a bar to review the evidence. A change from 50% to 75% is +25 percentage points. Try several tasks before adopting a setup. Save in Project memory and back up important sessions.",
        ],
    ],
    tr: [
        [
            "Bir görevle başla",
            "Derleyici görevi ile yeni bir katkıcıya projeyi anlatmayı dene veya Yeni deney seç. Prompt alanına isteğini, Bağlam alanına proje bilgilerini, Beceriler alanına ajanın uygulayabileceği yöntemi yaz.",
        ],
        [
            "Neyi başarı sayacağını belirle",
            "Başarı ölçütleri alanına her satıra bir ölçüt yaz. Düz metin yanıtta aranır. Başına ! koyduğun ifade yanıtta yer almamalı. Başına ? koyarsan sonucu sen kontrol edersin. Beklenen yanıtı skill içine yazma.",
        ],
        [
            "Ajanı ayrı oturumda dene",
            "Yanıtları kaydet’e bas. Girdiyi kopyala ile metni al. Aynı depo sürümünde yeni bir oturum aç. Araçları, modeli ve izinleri sabit tut. Yanıtı yapıştır veya Codex JSONL ya da Claude Code JSON dosyasından al. Ajanlar seçeneği ajan başlatmaz. Canlı modeller ücretli olabilir.",
        ],
        [
            "Skill kullanımını doğrula",
            "SKILL.md deneyi için Deney dosyaları içinden paketi indir. Paketi depo dışında tut. Her oturumdan önce yalnızca o denemenin overlay içeriğini temiz proje kopyasına ekle. Kullanımı ajanın işlem kaydından kontrol et. Kanıt yoksa Bilinmiyor seç.",
        ],
        [
            "Sonuçları yorumla",
            "Yanıtı Ajan çıktısı alanına yapıştır. Elle kontrol edilen her ölçüt için Geçti veya Kaldı seç. Çubuğa tıklayarak yanıtı incele. %50’den %75’e çıkış 25 yüzde puanlık artıştır. Bağlam sekmesinde daha kısa metni de dene. Sonucu kaydet ve Proje hafızası üzerinden yedek al.",
        ],
    ],
};

export default function Guide({
    language,
    close,
    start,
}: {
    language: Language;
    close: () => void;
    start?: (language: Language) => void;
}) {
    const [lang, setLang] = useState<Language>(language);
    return (
        <Modal
            title={lang === "tr" ? "Ajanlar nasıl karşılaştırılır?" : "How to compare agents"}
            close={close}
        >
            <div className="st-stack" lang={lang}>
                <div className="st-switch">
                    <button lang="en" aria-pressed={lang === "en"} onClick={() => setLang("en")}>
                        English
                    </button>
                    <button lang="tr" aria-pressed={lang === "tr"} onClick={() => setLang("tr")}>
                        Türkçe
                    </button>
                </div>
                {steps[lang].map(([title, body], index) => (
                    <div key={title}>
                        <h3>
                            {index + 1}. {title}
                        </h3>
                        <p>{body}</p>
                    </div>
                ))}
                {start && (
                    <div>
                        <h3>{lang === "tr" ? "Bir alıştırma seç" : "Practice tasks"}</h3>
                        <p className="st-muted">
                            {lang === "tr"
                                ? "Görevler puansız açılır. Kendi asistanından aldığın yanıtları ekleyerek karşılaştır."
                                : "Start unscored. Opening a task makes no model calls."}
                        </p>
                        <div className="pc-examples">
                            <a href={`/lab?task=meeting-notes&lang=${lang}`}>
                                {lang === "tr"
                                    ? "Toplantı notlarından iş listesi"
                                    : "Meeting notes to action items"}
                                <ArrowRight />
                            </a>
                            <a href={`/lab?task=mobile-menu&lang=${lang}`}>
                                {lang === "tr" ? "Mobil menü için düzeltme planı" : "Mobile menu fix plan"}
                                <ArrowRight />
                            </a>
                            <button onClick={() => start(lang)}>
                                {lang === "tr" ? "Derleyici görevini aç" : "Try the Compiler task"}
                                <ArrowRight />
                            </button>
                        </div>
                    </div>
                )}
            </div>
        </Modal>
    );
}
