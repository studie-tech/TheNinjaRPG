import {
  type ChakraStormStickView,
  JOYSTICK_RADIUS,
} from "@/hooks/useChakraStormSteering";

/** The on-screen stick a touch drag steers with: its ring where the drag began, and the knob. */
export const MiniGameJoystick = (props: ChakraStormStickView) => (
  <div
    className="pointer-events-none absolute z-[11]"
    style={{ left: props.x, top: props.y }}
  >
    <div
      className="absolute rounded-full border-2 border-white/40 bg-white/10"
      style={{
        width: JOYSTICK_RADIUS * 2,
        height: JOYSTICK_RADIUS * 2,
        left: -JOYSTICK_RADIUS,
        top: -JOYSTICK_RADIUS,
      }}
    />
    <div
      className="absolute h-10 w-10 rounded-full bg-white/60 shadow"
      style={{ left: props.dx - 20, top: props.dy - 20 }}
    />
  </div>
);
