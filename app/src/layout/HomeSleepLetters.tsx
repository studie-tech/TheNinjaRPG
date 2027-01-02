/** Drifting "zzZ" over a sleeper; reduced motion keeps the letters still. */
export const HomeSleepLetters = () =>
  ["z", "z", "Z"].map((letter, index) => (
    <span
      key={index}
      className="motion-safe:animate-home-sleep inline-block"
      style={{ animationDelay: `${-index}s`, fontSize: `${0.7 + index * 0.2}em` }}
    >
      {letter}
    </span>
  ));
