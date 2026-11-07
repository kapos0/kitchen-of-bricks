import type { VolumeGenerationMode } from "@/types/brick";

export interface SampleModel {
    id: string;
    title: string;
    description: string;
    mode: VolumeGenerationMode;
    defaultDepth: number;
    defaultWidth: number;
    createFile: () => Promise<File>;
}

function canvasToFile(
    draw: (ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, width: number, height: number) => void,
    fileName: string,
    width = 256,
    height = 256,
): Promise<File> {
    if (typeof OffscreenCanvas !== "undefined") {
        const canvas = new OffscreenCanvas(width, height);
        const ctx = canvas.getContext("2d");
        if (ctx) {
            draw(ctx, width, height);
            return canvas.convertToBlob({ type: "image/png" }).then((blob) =>
                new File([blob], fileName, { type: "image/png" })
            );
        }
    }

    if (typeof document !== "undefined") {
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (ctx) {
            draw(ctx, width, height);
            return new Promise((resolve) => {
                canvas.toBlob((blob) => {
                    resolve(new File([blob ?? new Blob()], fileName, { type: "image/png" }));
                }, "image/png");
            });
        }
    }

    return Promise.reject(new Error("Canvas context is unavailable."));
}

export const SAMPLE_MODELS: SampleModel[] = [
    {
        id: "coffee-mug",
        title: "3B Kupa / Bardak",
        description: "Kulplu ve içi boşluklu silindirik kahve kupası",
        mode: "CUP_REVOLVE",
        defaultDepth: 16,
        defaultWidth: 20,
        createFile: () =>
            canvasToFile((ctx, w, h) => {
                ctx.clearRect(0, 0, w, h);

                // Body of the mug (tall cylinder silhouette)
                const bodyX = 50;
                const bodyY = 60;
                const bodyW = 110;
                const bodyH = 150;

                // Main ceramic mug body (Deep blue / Cobalt)
                ctx.fillStyle = "#1E5AC8";
                ctx.beginPath();
                ctx.roundRect(bodyX, bodyY, bodyW, bodyH, [8, 8, 16, 16]);
                ctx.fill();

                // Decorative accent band (Warm gold / yellow)
                ctx.fillStyle = "#FFD700";
                ctx.fillRect(bodyX, bodyY + 45, bodyW, 25);

                // Coffee / interior rim accent (Dark brown)
                ctx.fillStyle = "#582A12";
                ctx.fillRect(bodyX + 8, bodyY, bodyW - 16, 12);

                // Handle (kulp) on the right side
                ctx.strokeStyle = "#1E5AC8";
                ctx.lineWidth = 26;
                ctx.lineCap = "round";
                ctx.beginPath();
                ctx.arc(bodyX + bodyW + 4, bodyY + bodyH * 0.48, 38, -Math.PI * 0.42, Math.PI * 0.42, false);
                ctx.stroke();

                // Inner cutout for the handle hole
                // Handled naturally by arc stroke!
            }, "kupa-bardak.png", 240, 240),
    },
    {
        id: "cute-duck",
        title: "3B Sevimli Ördek",
        description: "Organik hacimli yuvarlak heykelsi maskot",
        mode: "SCULPTED_ROUND",
        defaultDepth: 14,
        defaultWidth: 20,
        createFile: () =>
            canvasToFile((ctx) => {
                ctx.clearRect(0, 0, 240, 240);

                // Duck body (Bright Yellow)
                ctx.fillStyle = "#FFD100";
                ctx.beginPath();
                ctx.ellipse(110, 145, 65, 45, 0, 0, Math.PI * 2);
                ctx.fill();

                // Duck head
                ctx.beginPath();
                ctx.arc(145, 90, 36, 0, Math.PI * 2);
                ctx.fill();

                // Beak (Orange)
                ctx.fillStyle = "#FF6B00";
                ctx.beginPath();
                ctx.moveTo(175, 88);
                ctx.lineTo(215, 96);
                ctx.lineTo(175, 104);
                ctx.closePath();
                ctx.fill();

                // Eye (Black & White)
                ctx.fillStyle = "#111111";
                ctx.beginPath();
                ctx.arc(155, 82, 6, 0, Math.PI * 2);
                ctx.fill();
                ctx.fillStyle = "#FFFFFF";
                ctx.beginPath();
                ctx.arc(157, 80, 2, 0, Math.PI * 2);
                ctx.fill();

                // Wing detail (Orange-yellow)
                ctx.fillStyle = "#FFA500";
                ctx.beginPath();
                ctx.ellipse(95, 145, 35, 20, -0.2, 0, Math.PI * 2);
                ctx.fill();
            }, "sevimli-ordek.png", 240, 240),
    },
    {
        id: "sculpted-heart",
        title: "3B Kalp Heykeli",
        description: "Pürüzsüz kabartmalı kırmızı kalp",
        mode: "SCULPTED_ROUND",
        defaultDepth: 12,
        defaultWidth: 18,
        createFile: () =>
            canvasToFile((ctx) => {
                ctx.clearRect(0, 0, 240, 240);
                ctx.fillStyle = "#DC143C";

                ctx.beginPath();
                ctx.moveTo(120, 70);
                // Top left curve
                ctx.bezierCurveTo(120, 35, 55, 35, 55, 85);
                // Bottom left curve
                ctx.bezierCurveTo(55, 130, 95, 170, 120, 205);
                // Bottom right curve
                ctx.bezierCurveTo(145, 170, 185, 130, 185, 85);
                // Top right curve
                ctx.bezierCurveTo(185, 35, 120, 35, 120, 70);
                ctx.closePath();
                ctx.fill();

                // Glossy reflection highlight (White soft)
                ctx.fillStyle = "rgba(255, 255, 255, 0.4)";
                ctx.beginPath();
                ctx.ellipse(85, 75, 18, 10, -Math.PI / 4, 0, Math.PI * 2);
                ctx.fill();
            }, "kalp-heykeli.png", 240, 240),
    },
];
