const sides = ['top', 'right', 'bottom', 'left'] as const;

// The four narrow surfaces sample the content under a popup without filtering its reading area.
export function FloatingRim() {
  return (
    <span aria-hidden="true" className="floating-rim">
      {sides.map((side) => (
        <i key={side} data-side={side} />
      ))}
    </span>
  );
}

export function EdgeFilterDefinitions() {
  return (
    <>
      {sides.map((side, index) => (
        <filter
          key={side}
          id={'optic-edge-' + side}
          x="0%"
          y="0%"
          width="100%"
          height="100%"
          colorInterpolationFilters="sRGB"
        >
          <feImage
            href={maps[index]}
            x="0"
            y="0"
            width="100%"
            height="100%"
            preserveAspectRatio="none"
            result="normal"
          />
          <feDisplacementMap
            in="SourceGraphic"
            in2="normal"
            scale="19"
            xChannelSelector="R"
            yChannelSelector="G"
          />
        </filter>
      ))}
    </>
  );
}
const maps = sides.map((_, side) => {
  const horizontal = side === 0 || side === 2;
  const canvas = document.createElement('canvas');
  canvas.width = horizontal ? 1 : 32;
  canvas.height = horizontal ? 32 : 1;
  const ctx = canvas.getContext('2d')!,
    pixels = ctx.createImageData(canvas.width, canvas.height);
  for (let i = 0; i < 32; i++) {
    const t = side === 1 || side === 2 ? (31 - i) / 31 : i / 31;
    const bend = (side === 0 || side === 3 ? 1 : -1) * 115 * (1 - t) * (1 - t);
    pixels.data.set([128 + (horizontal ? 0 : bend), 128 + (horizontal ? bend : 0), 128, 255], 4 * i);
  }
  ctx.putImageData(pixels, 0, 0);
  return canvas.toDataURL('image/png');
});
