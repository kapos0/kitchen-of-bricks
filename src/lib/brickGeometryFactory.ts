import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { PHYSICAL_SPECS } from "@/constants/brickSpecs";

const TOP_PLATE_THICKNESS_MM = 1.6;
const COUPLING_TUBE_DIAMETER_MM = 6.51;
const HOLLOW_HEIGHT_MM = 8.0;
const CYLINDER_SEGMENTS = 24;

const geometryCache = new Map<string, THREE.BufferGeometry>();

function createBox(
    width: number,
    height: number,
    depth: number,
    y: number,
): THREE.BoxGeometry {
    const geometry = new THREE.BoxGeometry(width, height, depth);
    geometry.translate(0, y, 0);
    return geometry;
}

function createBrickGeometry(
    widthStuds: number,
    depthStuds: number,
    studToleranceMm: number,
): THREE.BufferGeometry {
    const outerWidth =
        widthStuds * PHYSICAL_SPECS.STUD_PITCH_MM -
        PHYSICAL_SPECS.INTER_BRICK_CLEARANCE_MM;
    const outerDepth =
        depthStuds * PHYSICAL_SPECS.STUD_PITCH_MM -
        PHYSICAL_SPECS.INTER_BRICK_CLEARANCE_MM;
    const innerWidth =
        outerWidth - 2 * PHYSICAL_SPECS.WALL_THICKNESS_MM;
    const innerDepth =
        outerDepth - 2 * PHYSICAL_SPECS.WALL_THICKNESS_MM;
    const geometries: THREE.BufferGeometry[] = [
        createBox(
            PHYSICAL_SPECS.WALL_THICKNESS_MM,
            PHYSICAL_SPECS.BRICK_HEIGHT_MM,
            outerDepth,
            PHYSICAL_SPECS.BRICK_HEIGHT_MM / 2,
        ),
        createBox(
            PHYSICAL_SPECS.WALL_THICKNESS_MM,
            PHYSICAL_SPECS.BRICK_HEIGHT_MM,
            outerDepth,
            PHYSICAL_SPECS.BRICK_HEIGHT_MM / 2,
        ),
        createBox(
            innerWidth,
            PHYSICAL_SPECS.BRICK_HEIGHT_MM,
            PHYSICAL_SPECS.WALL_THICKNESS_MM,
            PHYSICAL_SPECS.BRICK_HEIGHT_MM / 2,
        ),
        createBox(
            innerWidth,
            PHYSICAL_SPECS.BRICK_HEIGHT_MM,
            PHYSICAL_SPECS.WALL_THICKNESS_MM,
            PHYSICAL_SPECS.BRICK_HEIGHT_MM / 2,
        ),
        createBox(
            innerWidth,
            TOP_PLATE_THICKNESS_MM,
            innerDepth,
            PHYSICAL_SPECS.BRICK_HEIGHT_MM - TOP_PLATE_THICKNESS_MM / 2,
        ),
    ];

    geometries[0].translate(
        -outerWidth / 2 + PHYSICAL_SPECS.WALL_THICKNESS_MM / 2,
        0,
        0,
    );
    geometries[1].translate(
        outerWidth / 2 - PHYSICAL_SPECS.WALL_THICKNESS_MM / 2,
        0,
        0,
    );
    geometries[2].translate(
        0,
        0,
        -outerDepth / 2 + PHYSICAL_SPECS.WALL_THICKNESS_MM / 2,
    );
    geometries[3].translate(
        0,
        0,
        outerDepth / 2 - PHYSICAL_SPECS.WALL_THICKNESS_MM / 2,
    );

    const studRadius =
        (PHYSICAL_SPECS.STUD_DIAMETER_MM - studToleranceMm) / 2;
    const studY =
        PHYSICAL_SPECS.BRICK_HEIGHT_MM + PHYSICAL_SPECS.STUD_HEIGHT_MM / 2;
    for (let z = 0; z < depthStuds; z += 1) {
        for (let x = 0; x < widthStuds; x += 1) {
            const stud = new THREE.CylinderGeometry(
                studRadius,
                studRadius,
                PHYSICAL_SPECS.STUD_HEIGHT_MM,
                CYLINDER_SEGMENTS,
            );
            stud.translate(
                -outerWidth / 2 +
                    PHYSICAL_SPECS.STUD_PITCH_MM / 2 +
                    x * PHYSICAL_SPECS.STUD_PITCH_MM,
                studY,
                -outerDepth / 2 +
                    PHYSICAL_SPECS.STUD_PITCH_MM / 2 +
                    z * PHYSICAL_SPECS.STUD_PITCH_MM,
            );
            geometries.push(stud);
        }
    }

    if (widthStuds >= 2 && depthStuds >= 2) {
        const couplingRadius =
            (COUPLING_TUBE_DIAMETER_MM - studToleranceMm) / 2;
        for (let z = 0; z < depthStuds - 1; z += 1) {
            for (let x = 0; x < widthStuds - 1; x += 1) {
                const couplingTube = new THREE.CylinderGeometry(
                    couplingRadius,
                    couplingRadius,
                    HOLLOW_HEIGHT_MM,
                    CYLINDER_SEGMENTS,
                );
                couplingTube.translate(
                    -outerWidth / 2 +
                        PHYSICAL_SPECS.STUD_PITCH_MM +
                        x * PHYSICAL_SPECS.STUD_PITCH_MM,
                    HOLLOW_HEIGHT_MM / 2,
                    -outerDepth / 2 +
                        PHYSICAL_SPECS.STUD_PITCH_MM +
                        z * PHYSICAL_SPECS.STUD_PITCH_MM,
                );
                geometries.push(couplingTube);
            }
        }
    }

    const mergedGeometry = mergeGeometries(geometries, false);
    for (const geometry of geometries) {
        geometry.dispose();
    }
    if (!mergedGeometry) {
        throw new Error("Unable to merge printable brick geometries.");
    }

    mergedGeometry.computeVertexNormals();
    return mergedGeometry;
}

export function createPrintableBrickGeometry(
    widthStuds: number,
    depthStuds: number,
    studToleranceMm: number,
): THREE.BufferGeometry {
    if (
        !Number.isInteger(widthStuds) ||
        !Number.isInteger(depthStuds) ||
        widthStuds < 1 ||
        depthStuds < 1
    ) {
        throw new RangeError("Brick dimensions must be positive integers.");
    }
    if (
        !Number.isFinite(studToleranceMm) ||
        studToleranceMm < 0 ||
        studToleranceMm >= PHYSICAL_SPECS.STUD_DIAMETER_MM ||
        studToleranceMm >= COUPLING_TUBE_DIAMETER_MM
    ) {
        throw new RangeError(
            "studToleranceMm must be finite and keep all radii positive.",
        );
    }

    const cacheKey = `${widthStuds}x${depthStuds}:${studToleranceMm}`;
    const cachedGeometry = geometryCache.get(cacheKey);
    if (cachedGeometry) {
        return cachedGeometry.clone();
    }

    const geometry = createBrickGeometry(
        widthStuds,
        depthStuds,
        studToleranceMm,
    );
    geometryCache.set(cacheKey, geometry);
    return geometry.clone();
}
