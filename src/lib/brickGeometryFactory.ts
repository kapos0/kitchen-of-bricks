import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

const STUD_PITCH_MM = 8.0;
const BRICK_HEIGHT_MM = 9.6;
const STUD_DIAMETER_MM = 4.8;
const STUD_HEIGHT_MM = 1.7;
const WALL_THICKNESS_MM = 1.5;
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
    const outerWidth = widthStuds * STUD_PITCH_MM - 0.2;
    const outerDepth = depthStuds * STUD_PITCH_MM - 0.2;
    const innerWidth = outerWidth - 2 * WALL_THICKNESS_MM;
    const innerDepth = outerDepth - 2 * WALL_THICKNESS_MM;
    const geometries: THREE.BufferGeometry[] = [
        createBox(
            WALL_THICKNESS_MM,
            BRICK_HEIGHT_MM,
            outerDepth,
            BRICK_HEIGHT_MM / 2,
        ),
        createBox(
            WALL_THICKNESS_MM,
            BRICK_HEIGHT_MM,
            outerDepth,
            BRICK_HEIGHT_MM / 2,
        ),
        createBox(
            innerWidth,
            BRICK_HEIGHT_MM,
            WALL_THICKNESS_MM,
            BRICK_HEIGHT_MM / 2,
        ),
        createBox(
            innerWidth,
            BRICK_HEIGHT_MM,
            WALL_THICKNESS_MM,
            BRICK_HEIGHT_MM / 2,
        ),
        createBox(
            innerWidth,
            TOP_PLATE_THICKNESS_MM,
            innerDepth,
            BRICK_HEIGHT_MM - TOP_PLATE_THICKNESS_MM / 2,
        ),
    ];

    geometries[0].translate(-outerWidth / 2 + WALL_THICKNESS_MM / 2, 0, 0);
    geometries[1].translate(outerWidth / 2 - WALL_THICKNESS_MM / 2, 0, 0);
    geometries[2].translate(0, 0, -outerDepth / 2 + WALL_THICKNESS_MM / 2);
    geometries[3].translate(0, 0, outerDepth / 2 - WALL_THICKNESS_MM / 2);

    const studRadius = (STUD_DIAMETER_MM - studToleranceMm) / 2;
    const studY = BRICK_HEIGHT_MM + STUD_HEIGHT_MM / 2;
    for (let z = 0; z < depthStuds; z += 1) {
        for (let x = 0; x < widthStuds; x += 1) {
            const stud = new THREE.CylinderGeometry(
                studRadius,
                studRadius,
                STUD_HEIGHT_MM,
                CYLINDER_SEGMENTS,
            );
            stud.translate(
                -outerWidth / 2 + STUD_PITCH_MM / 2 + x * STUD_PITCH_MM,
                studY,
                -outerDepth / 2 + STUD_PITCH_MM / 2 + z * STUD_PITCH_MM,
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
                    -outerWidth / 2 + STUD_PITCH_MM + x * STUD_PITCH_MM,
                    HOLLOW_HEIGHT_MM / 2,
                    -outerDepth / 2 + STUD_PITCH_MM + z * STUD_PITCH_MM,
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
        studToleranceMm >= STUD_DIAMETER_MM ||
        studToleranceMm >= COUPLING_TUBE_DIAMETER_MM
    ) {
        throw new RangeError(
            "studToleranceMm must be finite and keep all radii positive.",
        );
    }

    const cacheKey = `${widthStuds}x${depthStuds}:${studToleranceMm}`;
    const cachedGeometry = geometryCache.get(cacheKey);
    if (cachedGeometry) {
        return cachedGeometry;
    }

    const geometry = createBrickGeometry(
        widthStuds,
        depthStuds,
        studToleranceMm,
    );
    geometryCache.set(cacheKey, geometry);
    return geometry;
}
