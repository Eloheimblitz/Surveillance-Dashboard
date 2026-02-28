import { useEffect, useRef } from "react";
import * as echarts from "echarts";

export default function Chart({ option, height = 320, mapConfig = null, onChartClick = null }) {
  const ref = useRef(null);

  useEffect(() => {
    if (!ref.current) return;
    if (mapConfig?.name && mapConfig?.geoJson) {
      echarts.registerMap(mapConfig.name, mapConfig.geoJson);
    }
    const chart = echarts.init(ref.current);
    if (onChartClick) {
      chart.on("click", onChartClick);
    }
    chart.setOption(option, true);
    const onResize = () => chart.resize();
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("resize", onResize);
      if (onChartClick) chart.off("click", onChartClick);
      chart.dispose();
    };
  }, [option, mapConfig, onChartClick]);

  return <div ref={ref} style={{ width: "100%", height }} />;
}
