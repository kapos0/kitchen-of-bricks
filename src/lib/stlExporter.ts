import * as THREE from "three";
import { STLExporter } from "three-stdlib";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { PHYSICAL_SPECS } from "@/constants/brickSpecs";
import type { PackedPart, PrintPlate } from "@/lib/platePacker";
import { createPrintableBrickGeometry } from "@/lib/brickGeometryFactory";

function mergePlateParts(
    parts: PackedPart[],
    studToleranceMm: number,
): THREE.BufferGeometry {
    if (parts.length === 0) {
        throw new Error("Cannot export an empty print plate.");
    }

    const geometries = parts.map((part) => {
        const geometry = createPrintableBrickGeometry(
            part.widthStuds,
            part.depthStuds,
            studToleranceMm,
        ).clone();
        const widthMm =
            part.widthStuds * PHYSICAL_SPECS.STUD_PITCH_MM -
            PHYSICAL_SPECS.INTER_BRICK_CLEARANCE_MM;
        const depthMm =
            part.depthStuds * PHYSICAL_SPECS.STUD_PITCH_MM -
            PHYSICAL_SPECS.INTER_BRICK_CLEARANCE_MM;
        geometry.translate(
            part.posXMm + widthMm / 2,
            0,
            part.posZMm + depthMm / 2,
        );
        return geometry;
    });
    const mergedGeometry = mergeGeometries(geometries, false);

    for (const geometry of geometries) {
        geometry.dispose();
    }
    if (!mergedGeometry) {
        throw new Error("Unable to merge print plate geometries.");
    }

    mergedGeometry.rotateX(Math.PI / 2);
    mergedGeometry.computeVertexNormals();
    return mergedGeometry;
}

function exportGeometryToBinaryStl(geometry: THREE.BufferGeometry): Blob {
    const mesh = new THREE.Mesh(geometry);
    const result = new STLExporter().parse(mesh, { binary: true });
    geometry.dispose();

    if (typeof result === "string") {
        throw new Error("STL exporter returned ASCII data instead of binary data.");
    }

    const binaryBuffer = new ArrayBuffer(result.byteLength);
    new Uint8Array(binaryBuffer).set(
        new Uint8Array(result.buffer, result.byteOffset, result.byteLength),
    );
    return new Blob([binaryBuffer], { type: "model/stl" });
}

export function exportPlateToBinarySTL(
    plate: PrintPlate,
    studToleranceMm: number,
): Blob {
    return exportGeometryToBinaryStl(
        mergePlateParts(plate.parts, studToleranceMm),
    );
}

export function exportCalibrationPairSTL(studToleranceMm: number): Blob {
    const testPartWidthMm =
        2 * PHYSICAL_SPECS.STUD_PITCH_MM -
        PHYSICAL_SPECS.INTER_BRICK_CLEARANCE_MM;
    const calibrationParts: PackedPart[] = [
        {
            partId: "2x2",
            widthStuds: 2,
            depthStuds: 2,
            posXMm: 5,
            posZMm: 5,
        },
        {
            partId: "2x2",
            widthStuds: 2,
            depthStuds: 2,
            posXMm: 5 + testPartWidthMm + 5,
            posZMm: 5,
        },
    ];

    return exportGeometryToBinaryStl(
        mergePlateParts(calibrationParts, studToleranceMm),
    );
}
