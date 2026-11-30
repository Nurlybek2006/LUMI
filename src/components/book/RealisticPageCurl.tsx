import { Canvas, ImageShader, Rect, Shader, Skia, type SkImage } from '@shopify/react-native-skia';
import { useDerivedValue, type SharedValue } from 'react-native-reanimated';

// Inverse projection of a sheet wrapped around a cylinder. The exposed back
// passes over the printed face, and the moving crease casts a shadow below.
export const curlEffect = Skia.RuntimeEffect.Make(`
uniform shader page;
uniform float width;
uniform float height;
uniform float amount;
uniform float direction;
uniform float grip;
uniform float3 paper;
half4 main(float2 xy) {
  float p = clamp(amount, 0.0, 1.0);
  if (p < 0.001) return page.eval(xy);
  if (p > 0.999) return half4(0.0);
  float x = direction > 0.0 ? xy.x : width - xy.x;
  float wave = sin(p * 3.141593);
  float radius = max(0.8, width * 0.11 * wave);
  float crease = width * (1.0 - p) + (xy.y / height - 0.5) * (grip - 0.5) * width * 0.27 * wave;
  float dx = x - crease;
  float a = asin(clamp(dx / radius, 0.0, 1.0));
  float back = crease + radius * (3.141593 - a) - min(dx, 0.0);
  if (dx <= radius && back <= width && back >= 0.0) {
    float u = direction > 0.0 ? back : width - back;
    half3 ghost = page.eval(float2(u, xy.y)).rgb;
    float3 reversePaper = mix(paper, float3(1.0, 0.98, 0.94), 0.13);
    float highlight = 0.075 * pow(sin(2.0 * a), 2.0);
    return half4(mix(reversePaper, ghost, 0.09) * (0.83 + 0.16 * cos(a)) + highlight, 1.0);
  }
  float front = crease + radius * a;
  if (dx <= 0.0) return page.eval(xy) * half4(half3(1.0 - 0.11 * wave * exp(dx / radius)), 1.0);
  if (dx <= radius && front <= width) {
    float u = direction > 0.0 ? front : width - front;
    return page.eval(float2(u, xy.y)) * half4(half3(0.77 + 0.23 * cos(a)), 1.0);
  }
  return half4(0.0, 0.0, 0.0, 0.20 * wave * exp(-max(0.0, dx-radius) / radius));
}`);

type Props = {
  image: SkImage; width: number; height: number; progress: SharedValue<number>;
  direction: -1 | 1; touchY: number; paperColor: string;
};

export function RealisticPageCurl({ image, width, height, progress, direction, touchY, paperColor }: Props) {
  const rgb = Number.parseInt(paperColor.slice(1), 16);
  const uniforms = useDerivedValue(() => ({
    width, height, amount: progress.value, direction, grip: Math.max(0, Math.min(1, touchY / height)),
    paper: [(rgb >> 16 & 255) / 255, (rgb >> 8 & 255) / 255, (rgb & 255) / 255],
  }));
  if (!curlEffect) return null;
  return <Canvas pointerEvents="none" style={{ position: 'absolute', left: 0, top: 0, width, height }}>
    <Rect x={0} y={0} width={width} height={height}>
      <Shader source={curlEffect} uniforms={uniforms}>
        <ImageShader image={image} tx="clamp" ty="clamp" fit="fill" rect={{ x: 0, y: 0, width, height }} />
      </Shader>
    </Rect>
  </Canvas>;
}
