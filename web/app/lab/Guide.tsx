"use client";

import { useState } from "react";
import { ArrowRight } from "lucide-react";
import { Modal } from "../components/Studio";

const steps = {
    en: [
        [
            "Choose one task",
            "Try Compiler task for an unscored Turkish onboarding task, or open New experiment. Use Prompt for the request, Context for project facts and Skills for reusable steps. To test how much context helps, try a shorter excerpt.",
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
            "Compiler task, bu depoda deneyebileceğin puansız bir görev açar. Kendi denemen için New experiment seç. Prompt alanına isteğini, Context alanına proje bilgilerini, Skills alanına ajanın izleyebileceği yöntemi yaz.",
        ],
        [
            "Neyi başarı sayacağını belirle",
            "Success checks alanına her satıra bir ölçüt yaz. Düz metin yanıtta aranır. Başına ! koyduğun ifade yanıtta yer almamalı. Başına ? koyarsan sonucu sen kontrol edersin. Beklenen yanıtı skill içine yazma.",
        ],
        [
            "Ajanı ayrı oturumda dene",
            "Record outputs’a bas. Copy input ile metni al. Aynı depo sürümünde yeni bir oturum aç. Araçları, modeli ve izinleri sabit tut. Yanıtı yapıştır veya Codex JSONL ya da Claude Code JSON dosyasından al. Agents seçeneği ajan başlatmaz. Live models ücretli olabilir.",
        ],
        [
            "Skill kullanımını doğrula",
            "SKILL.md deneyi için Trial files içinden paketi indir. Paketi depo dışında tut. Her oturumdan önce yalnızca o denemenin overlay içeriğini temiz proje kopyasına ekle. Kullanımı ajanın işlem kaydından kontrol et. Kanıt yoksa Unknown bırak.",
        ],
        [
            "Sonuçları yorumla",
            "Yanıtı Agent output alanına yapıştır. Elle kontrol edilen her ölçüt için Pass veya Fail seç. Çubuğa tıklayarak yanıtı incele. %50’den %75’e çıkış 25 yüzde puanlık artıştır. Context sekmesinde daha kısa metni de dene. Save ile kaydet ve Project memory’den yedek al.",
        ],
    ],
};

export default function Guide({
    turkish,
    close,
    start,
}: {
    turkish: boolean;
    close: () => void;
    start?: () => void;
}) {
    const [lang, setLang] = useState<"en" | "tr">(turkish ? "tr" : "en");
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
                        <h3>{lang === "tr" ? "Bir Türkçe görev seç" : "Practice tasks in Turkish"}</h3>
                        <p className="st-muted">
                            {lang === "tr"
                                ? "Görevler puansız açılır. Kendi asistanından aldığın yanıtları ekleyerek karşılaştır."
                                : "Start unscored. Opening a task makes no model calls."}
                        </p>
                        <div className="pc-examples">
                            <a href="/lab?task=meeting-notes">
                                {lang === "tr"
                                    ? "Toplantı notlarından iş listesi"
                                    : "Meeting notes to action items"}
                                <ArrowRight />
                            </a>
                            <a href="/lab?task=mobile-menu">
                                {lang === "tr" ? "Mobil menü için düzeltme planı" : "Mobile menu fix plan"}
                                <ArrowRight />
                            </a>
                            <button onClick={start}>
                                {lang === "tr" ? "Compiler görevini aç" : "Try the Compiler task"}
                                <ArrowRight />
                            </button>
                        </div>
                    </div>
                )}
            </div>
        </Modal>
    );
}
