import { updateSkillsSchema, skillsResponse, skillDetailResponse } from "./schemas.js";
import type { EndpointSpec } from "../../../http/contracts/endpoint-spec.js";

export const assistantSkillsEndpoints: EndpointSpec[] = [
  { operationId: "getAssistantSkills", method: "get", path: "/api/assistant/skills", tag: "助手设置", summary: "读取全部可选技能及来源", auth: true, response: skillsResponse,
    hint: "列出当前可选技能，不限于已启用项。来源 user=DATA_DIR/assets/skills 实例自有、builtin=内置自有、shared=服务端用户 ~/.agents/skills 通用目录。按名称合并，优先级 user > builtin > shared；关闭优先项不会回退同名低优先来源。默认开关：内置技能按随服务端发布的 skills-defaults 清单，通用与实例自建技能一律默认关闭；手动保存的选择始终优先并绑定来源。返回 id/name/description/source/defaultEnabled/enabled，不返回物理路径。GET 不创建目录或私有 config.json。开关和资产由所有聊天会话共用。" },
  { operationId: "getAssistantSkill", method: "get", path: "/api/assistant/skills/:name", tag: "助手设置", summary: "读取技能正文及来源", auth: true, response: skillDetailResponse,
    hint: "读取当前优先来源的完整 SKILL.md 及来源、助手启用状态，最多 100 KiB；合法名称为 1–64 位小写字母/数字与单连字符。共享目录与内置技能只读，读取正文不启用技能，不加载脚本或扩展。不存在的技能返回 404；非法技能名返回 400。" },
  { operationId: "saveAssistantSkills", method: "put", path: "/api/assistant/skills", tag: "助手设置", summary: "保存助手技能选择", auth: true, request: updateSkillsSchema, response: skillsResponse,
    hint: "overrides 整份替换，最后成功保存生效；键必须使用来源 id。保存绑定来源，同名来源新增/替换不继承旧授权；未知或被覆盖的来源身份返回 400。不会修改共享技能文件，也不会自动启用其他技能；下一轮按保存的选择装配，技能不扩大工具、路径或审批权限。" },
];
