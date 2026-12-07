precision mediump float;
/** @resolution */
uniform vec2 u_resolution;
/** @time */
uniform float u_time;
/** @label Spacing @default 14 @range 4, 60 */
uniform float u_spacing;
/** @label Thickness @default 0.22 @range 0.05, 0.9 */
uniform float u_thickness;
/** @label Speed @default 18 @range 0, 100 */
uniform float u_speed;
/** @label Line Color @color @default #ffffff */
uniform vec4 u_line;
/** @label Background @color @default #121214 */
uniform vec4 u_bg;
void main(){
  vec2 p=gl_FragCoord.xy;
  float d=(p.x+p.y-u_time*u_speed)/u_spacing;
  float f=fract(d);
  float w=1.2/u_spacing;
  float l=smoothstep(0.0,w,f)-smoothstep(u_thickness,u_thickness+w,f);
  gl_FragColor=mix(u_bg,u_line,l);
}