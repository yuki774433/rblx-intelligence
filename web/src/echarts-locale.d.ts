/** O ECharts publica os idiomas sem tipos. */
declare module "echarts/i18n/langPT-br-obj.js" {
  import type { registerLocale } from "echarts/core";
  const locale: Parameters<typeof registerLocale>[1];
  export default locale;
}
