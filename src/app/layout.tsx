import type { Metadata } from "next";
import "@/globals.css";

export const metadata: Metadata = {
    title: "Brickify",
    description:
        "Görsellerini katmanlı, basılabilir brick modellerine dönüştür.",
    openGraph: {
        title: "Brickify",
        description:
            "Görsellerini katmanlı, basılabilir brick modellerine dönüştür.",
    },
};

export default function RootLayout({
    children,
}: {
    children: React.ReactNode;
}) {
    return (
        <html
            lang="tr"
            className="h-full overflow-hidden"
            suppressHydrationWarning
        >
            <body className="h-full overflow-hidden">{children}</body>
        </html>
    );
}
