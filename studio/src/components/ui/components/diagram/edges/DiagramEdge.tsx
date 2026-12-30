import { useLayoutEffect, useRef, useState } from "react";
import type { ElementProps } from "../../../utilities/types";
import { useMergedRef } from "../../../utilities/useMergedRef";
import type { Marker, PositionedEdge } from "../types";
import {
  filledArrowInset,
  pathFor,
  shaftGeometry,
} from "../layout/connectorPaths";
import s from "../Diagram.module.css";

const markerNames: Marker[] = [
  "arrow",
  "open",
  "triangle",
  "diamond",
  "filled-diamond",
  "crow",
  "one",
  "optional",
  "many",
  "zero-many",
  "zero-one",
  "one-many",
];
// Match painted dimensions, including the round outline: 10 × 10 for
// directional arrows and inheritance, 12 × 10 for diamonds.
// ER cardinality retains its own spacing.
// Anchor the filled arrow half a unit inside its base so the shaft meets it.
export { filledArrowInset } from "../layout/connectorPaths";
const markerTip = 19;
const defaultMarkerStroke = 1.5;
const arrowSize = 10;
const diamondLength = 12;
function outlineSize(size: number, strokeWidth: number) {
  return Math.max(1, size - strokeWidth);
}

// A hollow symbol covers the shaft behind its tip. End the last full dash
// at its rear vertex; open arrows receive a full dash at the tip itself.
function dashContactInset(marker: Marker, strokeWidth: number) {
  if (marker === "triangle") return outlineSize(arrowSize, strokeWidth);
  if (marker === "diamond" || marker === "filled-diamond")
    return outlineSize(diamondLength, strokeWidth);
  return 0;
}
function directionalMarker(marker: Marker | undefined): marker is Marker {
  return (
    marker !== undefined &&
    ["arrow", "open", "triangle", "diamond", "filled-diamond"].includes(marker)
  );
}
export interface DiagramMarkersProps extends ElementProps<"defs", "children"> {
  prefix: string;
  markerStrokeWidth?: number;
  /** Explicit custom relationship stroke, rather than the theme token. */
  customStrokeWidth?: number;
}
export function DiagramMarkers({
  prefix,
  markerStrokeWidth = defaultMarkerStroke,
  customStrokeWidth,
  ...props
}: DiagramMarkersProps) {
  const outline = outlineSize(arrowSize, markerStrokeWidth);
  const diamond = outlineSize(diamondLength, markerStrokeWidth);
  const half = outline / 2;
  const outlinedArrow = `M${markerTip - outline} ${-half}L${markerTip} 0L${markerTip - outline} ${half}`;
  const diamondPath = `M${markerTip - diamond} 0L${markerTip - diamond / 2} ${-half}L${markerTip} 0L${markerTip - diamond / 2} ${half}Z`;
  return (
    <defs {...props}>
      {markerNames.map((name) => (
        <marker
          key={name}
          id={prefix + "-" + name}
          viewBox="-2 -8 22 16"
          markerWidth={22}
          markerHeight={16}
          refX={name === "arrow" ? markerTip - filledArrowInset : markerTip}
          refY={0}
          orient="auto-start-reverse"
          markerUnits="userSpaceOnUse"
          overflow="visible"
        >
          <g
            className={s.relationshipMarker}
            style={{ strokeWidth: customStrokeWidth }}
            stroke="context-stroke"
            fill="none"
          >
            {name === "arrow" ? (
              <path d="M9 -5L19 0L9 5Z" fill="context-stroke" stroke="none" />
            ) : name === "open" ? (
              <path d={outlinedArrow} />
            ) : name === "triangle" ? (
              <path className={s.markerSurface} d={outlinedArrow + "Z"} />
            ) : name === "diamond" || name === "filled-diamond" ? (
              <path
                className={name === "diamond" ? s.markerSurface : undefined}
                d={diamondPath}
                fill={name === "filled-diamond" ? "context-stroke" : undefined}
              />
            ) : (
              <>
                {name === "one" && <path d="M9 -6V6M16 -6V6" />}
                {name === "one-many" && <path d="M4 -6V6" />}
                {(name === "crow" ||
                  name === "many" ||
                  name === "one-many" ||
                  name === "zero-many") && (
                  <path d="M4 0H19M10 0L19 -6.5M10 0L19 6.5" />
                )}
                {(name === "one" ||
                  name === "zero-one" ||
                  name === "optional") && <path d="M4 0H19" />}
                {(name === "optional" ||
                  name === "zero-one" ||
                  name === "zero-many") && (
                  <circle className={s.markerSurface} cx={4} cy={0} r={3.5} />
                )}
                {name === "zero-one" && <path d="M16 -6V6" />}
              </>
            )}
          </g>
        </marker>
      ))}
    </defs>
  );
}
export interface DiagramEdgeProps extends ElementProps<"path", "d"> {
  edge: PositionedEdge;
  markerPrefix: string;
  markerStrokeWidth?: number;
  /** Paint clearance outside the geometric start/end outline, in SVG units. */
  startInset?: number;
  endInset?: number;
  /** Use sharp orthogonal corners rather than rounded bends. */
  squareBends?: boolean;
}
export function DiagramEdge({
  edge,
  markerPrefix,
  markerStrokeWidth = defaultMarkerStroke,
  startInset = 0,
  endInset = 0,
  squareBends = false,
  className,
  ref,
  ...props
}: DiagramEdgeProps) {
  const style = edge.edge.style;
  const { dashed, thick } = edge.edge;
  const start = edge.sharedBranch ? undefined : edge.edge.start;
  const end = edge.sharedBranch ? undefined : edge.edge.end;
  const shaft = shaftGeometry(edge, startInset, endInset);
  const d = pathFor(shaft.points, shaft.curve, squareBends);
  const pathRef = useRef<SVGPathElement>(null);
  const mergedRef = useMergedRef(pathRef, ref);
  const [dashOffset, setDashOffset] = useState<number>();
  // Preserve explicitly authored dash patterns and offsets. Only the default
  // 5:4 pattern gets a phase correction, never an added solid shaft segment.
  const alignDash =
    dashed &&
    !style?.dash &&
    props.strokeDashoffset === undefined &&
    props.style?.strokeDashoffset === undefined;
  useLayoutEffect(() => {
    const path = pathRef.current;
    if (!alignDash || !path || typeof path.getTotalLength !== "function") {
      setDashOffset(undefined);
      return;
    }
    let phase: number;
    if (directionalMarker(end)) {
      const contact = Math.max(
        0,
        path.getTotalLength() - dashContactInset(end, markerStrokeWidth),
      );
      phase = 5 - contact;
    } else if (directionalMarker(start)) {
      phase = -dashContactInset(start, markerStrokeWidth);
    } else {
      setDashOffset(undefined);
      return;
    }
    setDashOffset(((phase % 9) + 9) % 9);
  }, [alignDash, d, start, end, markerStrokeWidth]);
  return (
    <path
      {...props}
      ref={mergedRef}
      className={[s.edge, className].filter(Boolean).join(" ")}
      data-edge-from={edge.edge.from}
      data-edge-to={edge.edge.to}
      d={d}
      markerStart={start ? `url(#${markerPrefix}-${start})` : undefined}
      markerEnd={end ? `url(#${markerPrefix}-${end})` : undefined}
      style={{
        ...props.style,
        stroke: style?.stroke,
        strokeWidth:
          style?.strokeWidth ?? (thick ? 2.5 : props.style?.strokeWidth),
        strokeDasharray: style?.dash ?? (dashed ? "5 4" : undefined),
        strokeDashoffset: alignDash
          ? dashOffset
          : props.style?.strokeDashoffset,
      }}
    />
  );
}
