import type { BOMItem, PrinterConfig } from "@/types/brick";
import { PHYSICAL_SPECS } from "@/constants/brickSpecs";

const EDGE_MARGIN_MM = 5;

export interface PackedPart {
    partId: string;
    widthStuds: number;
    depthStuds: number;
    posXMm: number;
    posZMm: number;
}

export interface PrintPlate {
    plateId: string;
    colorId: string;
    colorName: string;
    colorHex: string;
    plateNumber: number;
    parts: PackedPart[];
}

interface ExpandedPart {
    partId: string;
    widthStuds: number;
    depthStuds: number;
    widthMm: number;
    depthMm: number;
}

interface ColorGroup {
    colorId: string;
    colorName: string;
    colorHex: string;
    parts: ExpandedPart[];
}

function toMillimeters(studs: number): number {
    return (
        studs * PHYSICAL_SPECS.STUD_PITCH_MM -
        PHYSICAL_SPECS.INTER_BRICK_CLEARANCE_MM
    );
}

function expandAndSortParts(items: BOMItem[]): ExpandedPart[] {
    const parts: ExpandedPart[] = [];

    for (const item of items) {
        if (!Number.isInteger(item.count) || item.count < 0) {
            throw new RangeError(
                `BOM count for "${item.partId}" must be a non-negative integer.`,
            );
        }

        for (let index = 0; index < item.count; index += 1) {
            parts.push({
                partId: item.partId,
                widthStuds: item.widthStuds,
                depthStuds: item.depthStuds,
                widthMm: toMillimeters(item.widthStuds),
                depthMm: toMillimeters(item.depthStuds),
            });
        }
    }

    return parts.sort((first, second) => {
        const areaDifference =
            second.widthMm * second.depthMm -
            first.widthMm * first.depthMm;
        if (areaDifference !== 0) {
            return areaDifference;
        }

        return (
            second.depthMm - first.depthMm ||
            first.partId.localeCompare(second.partId, "en")
        );
    });
}

function createPlate(
    group: ColorGroup,
    plateNumber: number,
): PrintPlate {
    return {
        plateId: `${group.colorId}-${plateNumber}`,
        colorId: group.colorId,
        colorName: group.colorName,
        colorHex: group.colorHex,
        plateNumber,
        parts: [],
    };
}

export function packBOMIntoPlates(
    bom: BOMItem[],
    config: PrinterConfig,
): PrintPlate[] {
    if (
        !Number.isFinite(config.bedWidthMm) ||
        !Number.isFinite(config.bedDepthMm) ||
        config.bedWidthMm <= EDGE_MARGIN_MM * 2 ||
        config.bedDepthMm <= EDGE_MARGIN_MM * 2
    ) {
        throw new RangeError(
            "Printer bed dimensions must exceed the 10mm safety envelope.",
        );
    }
    if (!Number.isFinite(config.partSpacingMm) || config.partSpacingMm < 0) {
        throw new RangeError("partSpacingMm must be a non-negative number.");
    }

    const groups = new Map<string, ColorGroup>();
    for (const item of bom) {
        if (item.count === 0) {
            continue;
        }
        const existing = groups.get(item.colorId);
        if (existing) {
            existing.parts.push(...expandAndSortParts([item]));
        } else {
            groups.set(item.colorId, {
                colorId: item.colorId,
                colorName: item.colorName,
                colorHex: item.colorHex,
                parts: expandAndSortParts([item]),
            });
        }
    }

    const maxX = config.bedWidthMm - EDGE_MARGIN_MM;
    const maxZ = config.bedDepthMm - EDGE_MARGIN_MM;
    const plates: PrintPlate[] = [];

    for (const group of groups.values()) {
        group.parts.sort(
            (first, second) =>
                second.widthMm * second.depthMm -
                    first.widthMm * first.depthMm ||
                second.depthMm - first.depthMm ||
                first.partId.localeCompare(second.partId, "en"),
        );

        let plateNumber = 1;
        let plate = createPlate(group, plateNumber);
        plates.push(plate);
        let currentX = EDGE_MARGIN_MM;
        let currentZ = EDGE_MARGIN_MM;
        let rowDepth = 0;

        for (const part of group.parts) {
            if (
                part.widthMm > maxX - EDGE_MARGIN_MM ||
                part.depthMm > maxZ - EDGE_MARGIN_MM
            ) {
                throw new RangeError(
                    `Part "${part.partId}" does not fit on the configured printer bed.`,
                );
            }

            if (
                currentX > EDGE_MARGIN_MM &&
                currentX + part.widthMm > maxX
            ) {
                currentX = EDGE_MARGIN_MM;
                currentZ += rowDepth + config.partSpacingMm;
                rowDepth = 0;
            }

            if (currentZ + part.depthMm > maxZ) {
                plateNumber += 1;
                plate = createPlate(group, plateNumber);
                plates.push(plate);
                currentX = EDGE_MARGIN_MM;
                currentZ = EDGE_MARGIN_MM;
                rowDepth = 0;
            }

            plate.parts.push({
                partId: part.partId,
                widthStuds: part.widthStuds,
                depthStuds: part.depthStuds,
                posXMm: currentX,
                posZMm: currentZ,
            });
            currentX += part.widthMm + config.partSpacingMm;
            rowDepth = Math.max(rowDepth, part.depthMm);
        }
    }

    return plates;
}
