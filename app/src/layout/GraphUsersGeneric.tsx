"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import type Cytoscape from "cytoscape";
import React, { useCallback, useEffect, useMemo, useRef } from "react";
import CytoscapeComponent from "react-cytoscapejs";
import { useForm, useWatch } from "react-hook-form";
import type { z } from "zod";
import { IMG_AVATAR_DEFAULT } from "@/drizzle/constants";
import UserSearchSelect from "@/layout/UserSearchSelect";
import { getEffectiveColorTheme } from "@/libs/themePreference";
import { isErrorFromSource } from "@/utils/error";
import { isMobile } from "@/utils/hardware";
import { useActiveLayout } from "@/utils/LayoutContext";
import { getSearchValidator } from "@/validators/register";

interface GraphUsersGenericProps {
  hideDefault?: boolean;
  /** A focused investigation uses a deterministic, non-simulated account layout. */
  focusId?: string;
  hideSearch?: boolean;
  onNodeSelect?: (id: string) => void;
  nodes: { id: string; label: string; img: string | null }[];
  edges: {
    source: string;
    target: string;
    label: string;
    weight: number;
  }[];
}
const GraphUsersGeneric = (
  props: GraphUsersGenericProps,
): React.ReactElement | null => {
  // State
  const activeLayout = useActiveLayout();
  const onNodeSelectRef = useRef(props.onNodeSelect);
  useEffect(() => {
    onNodeSelectRef.current = props.onNodeSelect;
  }, [props.onNodeSelect]);
  const cyRef = useRef<Cytoscape.Core | null>(null);
  const isMountedRef = useRef(true);
  const layoutRunningRef = useRef(false);
  const layoutInstanceRef = useRef<Cytoscape.Layouts | null>(null);
  const isMobileDevice = isMobile();
  const color = getEffectiveColorTheme(activeLayout) === "dark" ? "white" : "black";

  // Extract stop logic to useCallback to avoid side effects in render
  const stopLayout = useCallback(() => {
    if (layoutRunningRef.current && layoutInstanceRef.current) {
      try {
        layoutInstanceRef.current.stop();
      } catch (e) {
        // Only the known "already stopped" error from cytoscape is expected
        if (
          e instanceof Error &&
          !isErrorFromSource(e, "cytoscape", "already stopped")
        ) {
          console.warn("Unexpected error stopping layout:", e);
        }
      } finally {
        // Always reset refs regardless of whether stop() succeeded or threw
        layoutRunningRef.current = false;
        layoutInstanceRef.current = null;
      }
    }
  }, []);

  // ReactCytoscapeComponent owns core destruction. The child may already have destroyed
  // it before this cleanup runs, so never reconfigure or destroy that core a second time.
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (cyRef.current && !cyRef.current.destroyed()) stopLayout();
      cyRef.current = null;
      layoutInstanceRef.current = null;
      layoutRunningRef.current = false;
    };
  }, [stopLayout]);

  // Set Cytoscape
  const setCytoscape = useCallback((ref: cytoscape.Core) => {
    if (ref && !ref.destroyed()) {
      isMountedRef.current = true;
      if (cyRef.current !== ref)
        ref.on("tap", "node", (event) => onNodeSelectRef.current?.(event.target.id()));
      cyRef.current = ref;
    }
  }, []);

  // User Searching
  const userSearchSchema = getSearchValidator({ max: 10 });
  const userSearchMethods = useForm<z.infer<typeof userSearchSchema>>({
    resolver: zodResolver(userSearchSchema),
    defaultValues: { username: "", users: [] },
  });

  const watchedUsers = useWatch({
    control: userSearchMethods.control,
    name: "users",
    defaultValue: [],
  });

  // Memoize highlights array to provide stable reference
  const highlights = useMemo(() => {
    return [
      ...watchedUsers.map((u) => u.userId),
      ...(props.focusId ? [props.focusId] : []),
    ];
  }, [watchedUsers, props.focusId]);

  const joinedHighlights = [...highlights].sort((a, b) => (a < b ? -1 : 1)).join(",");

  // If we are highlighting users, find out which users to show
  // Memoize showIds to prevent triggering elements recalculation every render
  const showIds = useMemo(() => {
    return highlights.length > 0
      ? props.edges
          .filter((e) => highlights.includes(e.source) || highlights.includes(e.target))
          .flatMap((edge) => [edge.source, edge.target])
      : props.hideDefault
        ? []
        : null;
  }, [highlights, props.edges, props.hideDefault]);

  // Memoize elements array to provide stable reference for useMemo dependencies
  const elements = useMemo(() => {
    const maxWeight = Math.max(...props.edges.map((x) => x.weight));
    return [
      ...props.nodes
        .filter((n) => !showIds || showIds.includes(n.id))
        .map((user) => ({ data: user })),
      ...props.edges
        .filter(
          (e) => !showIds || (showIds.includes(e.source) && showIds.includes(e.target)),
        )
        .map((e) => ({
          data: {
            ...e,
            weight: (5 * maxWeight) / e.weight,
            strength: e.weight / maxWeight,
          },
        })),
    ];
  }, [props.nodes, props.edges, showIds]);

  // Stop any running layout before re-rendering graph, then run new layout
  useEffect(() => {
    stopLayout();

    // Run layout after elements change
    if (cyRef.current && isMountedRef.current) {
      if (props.focusId) {
        cyRef.current
          .layout({
            name: "concentric",
            animate: false,
            fit: true,
            padding: 20,
            minNodeSpacing: 40,
            levelWidth: () => 1,
            concentric: (node) => (node.id() === props.focusId ? 2 : 1),
          })
          .run();
        return;
      }
      const layout = cyRef.current.layout({
        name: "cose",
        idealEdgeLength: (edge) => edge.data().weight as number,
        nodeOverlap: 20,
        refresh: 20,
        fit: true,
        padding: 30,
        randomize: true,
        componentSpacing: 100,
        nodeRepulsion: () => 400000,
        edgeElasticity: (edge) => edge.data().weight as number,
        nestingFactor: 5,
        gravity: 80,
        numIter: isMobileDevice ? 500 : 1000,
        initialTemp: 200,
        coolingFactor: 0.95,
        minTemp: 1.0,
        // Track layout lifecycle
        ready: () => {
          if (isMountedRef.current) {
            layoutRunningRef.current = true;
          }
        },
        stop: () => {
          layoutRunningRef.current = false;
          layoutInstanceRef.current = null;
        },
      });
      layoutInstanceRef.current = layout;
      layout.run();
    }
  }, [joinedHighlights, elements, stopLayout, isMobileDevice, props.focusId]);

  // Memo
  const graph = useMemo(() => {
    return (
      <div className="h-full w-full">
        <CytoscapeComponent
          elements={elements}
          cy={setCytoscape}
          layout={{ name: "preset" }}
          style={{ width: "100%", height: "100%" }}
          stylesheet={
            [
              {
                selector: "edge",
                style: {
                  "curve-style": "bezier",
                  "target-arrow-shape": "triangle",
                  color: color,
                },
              },
              {
                selector: "edge[label]",
                style: {
                  label: "data(label)",
                  width: props.focusId ? "mapData(strength, 0, 1, 1, 6)" : 3,
                  "edge-text-rotation": "autorotate",
                  "font-size": props.focusId ? 12 : 8,
                  color: color,
                },
              },
              {
                selector: "node[label]",
                style: {
                  label: "data(label)",
                  "font-size": props.focusId ? 14 : 8,
                  ...(props.focusId
                    ? { "text-wrap": "ellipsis", "text-max-width": 100 }
                    : {}),
                  color: color,
                },
              },
              ...props.nodes.map((node) => {
                const highlighted = highlights.includes(node.id);
                return {
                  selector: `#${node.id}`,
                  style: {
                    backgroundImage: props.focusId
                      ? node.img || "none"
                      : node.img || IMG_AVATAR_DEFAULT,
                    ...(props.focusId
                      ? { backgroundColor: highlighted ? "#965522" : "#c6a378" }
                      : {}),
                    ...(props.focusId && highlighted
                      ? {
                          color: "white",
                          "text-valign": "center",
                          "text-max-width": 65,
                        }
                      : {}),
                    backgroundWidth: "100%",
                    backgroundHeight: "100%",
                    shape: "ellipse",
                    width: highlighted ? 60 : 30,
                    height: highlighted ? 60 : 30,
                    borderWidth: highlighted ? 5 : 1,
                    borderColor: highlighted ? (props.focusId ? color : "red") : color,
                  },
                };
              }),
            ] as Cytoscape.StylesheetStyle[]
          }
        />
      </div>
    );
  }, [
    joinedHighlights,
    elements,
    setCytoscape,
    props.nodes,
    highlights,
    color,
    props.focusId,
  ]);

  // Render
  return (
    <div className="relative h-full w-full">
      {!props.hideSearch && (
        <div className="absolute top-0 z-50 w-full">
          <UserSearchSelect
            useFormMethods={userSearchMethods}
            label="Users to highlight"
            showAi={false}
            showYourself={true}
            maxUsers={10}
          />
        </div>
      )}
      {graph}
    </div>
  );
};

export default React.memo(GraphUsersGeneric);
