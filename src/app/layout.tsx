import type { Metadata } from "next";
import "@/globals.css";

export const metadata: Metadata = {
    title: "Kitchen of Bricks",
    description:
        "With an online brick application, you can create your own bricks based on the designs you choose, and then build models either digitally online or physically using a 3D printer.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
    return (
        <html lang="en">
            <body className="min-h-full flex flex-col">{children}</body>
        </html>
    );
}
