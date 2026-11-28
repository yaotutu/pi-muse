import { createWeatherService } from "./domain/weather-service.js";
import { weatherAgent, weatherTool } from "./agent/weather.js";
import type { Capability } from "../contract.js";

export { createOpenMeteoTransport } from "./provider/open-meteo.js";

export const capability = {
  id: "weather",
  optional: true,
  createService: createWeatherService,
  tools: {
    names: weatherAgent.tools,
    order: 120,
    create: ({ weather }) => weather ? [weatherTool(weather)] : [],
    promptPath: weatherAgent.promptPath,
  },
} as const satisfies Capability;
