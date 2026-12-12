import type { Metadata } from "next";
import "./globals.css";
import { LanguageProvider } from "@/lib/i18n/Language";
import Sidebar from "./components/Sidebar";
import ToastProvider from "./components/ToastProvider";

const TAGLINE = "Catch weak prompts before you spend an agent run";

export const metadata: Metadata = {
    title: "Prompt Compiler",
    description: TAGLINE,
    openGraph: {
        images: [{ url: "https://prcompiler.com/tour/cover.jpg", alt: "Prompt Compiler product tour" }],
        title: "Prompt Compiler",
        description: TAGLINE,
        type: "website",
    },
    twitter: {
        card: "summary_large_image",
        images: ["https://prcompiler.com/tour/cover.jpg"],
        title: "Prompt Compiler",
        description: TAGLINE,
    },
};

export default function RootLayout({
    children,
}: Readonly<{
    children: React.ReactNode;
}>) {
    return (
        <html lang="en" suppressHydrationWarning>
            <head>
                <script
                    dangerouslySetInnerHTML={{
                        __html: "try{if(localStorage.getItem('compiler.theme')==='dark')document.documentElement.dataset.theme='dark'}catch{}",
                    }}
                />
            </head>
            <body className="antialiased" suppressHydrationWarning>
                <LanguageProvider>
                    <ToastProvider />
                    <div className="pc-shell">
                        <Sidebar />
                        <div className="pc-content">{children}</div>
                    </div>
                </LanguageProvider>
            </body>
        </html>
    );
}
