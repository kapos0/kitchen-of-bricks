import type { Metadata } from "next";
import "@/globals.css";

export const metadata: Metadata = {
    title: "Lego'nun Mutfağı",
    description:
        "Görsellerini katmanlı, basılabilir brick modellerine dönüştür.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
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
