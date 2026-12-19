window.__ModuleLoader__.load({
	id: "dsh-wakatime-plugin",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
		let react = require("react");
		let react_jsx_runtime = require("react/jsx-runtime");
		const API_KEY_PATTERN = /^waka_[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
		const API_KEY_PAGE_URL = "https://wakatime.com/settings/api-key";
		const OAUTH_TOKEN_PAGE_URL = "https://wakatime.com/oauth";
		const REPORT_INTERVAL_MAX_SECONDS = 3600;
		const DIGIT_GROUP_SIZES = {
			thousand: 3,
			myriad: 4
		};
		const WEB_STATUS_PATH = "/api/wakatime/status";
		const WEB_CONFIG_PATH = "/api/wakatime/config";
		const WEB_CREDENTIAL_PATH = "/api/wakatime/credential";
		const WEB_LOGS_PATH = "/api/wakatime/logs";
		const WEB_SYNC_PATH = "/api/wakatime/sync";
		const WEB_CREDENTIAL_CLEAR_PATH = "/api/wakatime/credential/clear";
		const WEB_RETRY_PATH = "/api/wakatime/retry";
		const WEB_MIGRATE_PATH = "/api/wakatime/migrate";
		const SYNC_FORCE_HEADER = "x-dsh-wakatime-force";
		const SYNC_CLIENT_HEADER = "x-dsh-wakatime-client";
		//#endregion
		//#region src/credential-format.ts
		const SLOT_CREDENTIAL_TYPE = {
			write: "api_key",
			read: "oauth"
		};
		function detectCredentialType(input) {
			const value = input.trim();
			if (!value) return {
				ok: false,
				reason: "empty"
			};
			if (value.startsWith("waka_sec_")) return {
				ok: false,
				reason: "client_secret"
			};
			if (value.startsWith("waka_tok_")) {
				if (/\s/.test(value)) return {
					ok: false,
					reason: "oauth_format"
				};
				if (value.length > 4096) return {
					ok: false,
					reason: "oauth_format"
				};
				return value.length >= 20 ? {
					ok: true,
					type: "oauth"
				} : {
					ok: false,
					reason: "oauth_format"
				};
			}
			if (value.startsWith("waka_")) {
				if (!API_KEY_PATTERN.test(value)) return {
					ok: false,
					reason: "api_key_format"
				};
				return value.length === 41 ? {
					ok: true,
					type: "api_key"
				} : {
					ok: false,
					reason: "api_key_format"
				};
			}
			return {
				ok: false,
				reason: "unknown"
			};
		}
		function detectSlotCredential(input, slot) {
			const detection = detectCredentialType(input);
			if (!detection.ok) return detection;
			if (detection.type !== SLOT_CREDENTIAL_TYPE[slot]) return {
				ok: false,
				reason: "wrong_slot"
			};
			return detection;
		}
		//#endregion
		//#region src/metrics.ts
		function formatThinkingDuration(millis) {
			const totalSeconds = Math.floor(Math.max(millis, 0) / 1e3);
			const pad = (value) => String(value).padStart(2, "0");
			const hours = Math.floor(totalSeconds / 3600);
			const minutes = Math.floor(totalSeconds % 3600 / 60);
			return `${pad(hours)}:${pad(minutes)}:${pad(totalSeconds % 60)}`;
		}
		function groupDigits(value, groupSize) {
			const safe = Number.isFinite(value) ? Math.trunc(value) : 0;
			const digits = Math.abs(safe).toString();
			const size = Math.max(1, Math.trunc(groupSize));
			const groups = [];
			for (let end = digits.length; end > 0; end -= size) groups.unshift(digits.slice(Math.max(0, end - size), end));
			return `${safe < 0 ? "-" : ""}${groups.join(",")}`;
		}
		function averageOutputSpeed(outputTokens, thinkingMs) {
			if (thinkingMs <= 0) return 0;
			return Math.floor(outputTokens / (thinkingMs / 1e3));
		}
		function effectiveTokens(stats) {
			return stats.inputTokens + (stats.cacheReadTokens ?? 0) + (stats.cacheWriteTokens ?? 0) + stats.outputTokens;
		}
		//#endregion
		//#region \0dsh-css:src\client\WakatimeTab.module.css.mjs
		const css = ".ZeJClG_tab{box-sizing:border-box;--wakatime-tab-inline-padding:60px;--wakatime-table-font-scale:1.5;width:100%;color:var(--dsw-alias-label-primary);font:var(--dsw-font-s-14);padding:12px 0 24px}.ZeJClG_column{flex-direction:column;width:100%;min-width:0;display:flex;container:ZeJClG_wakatime-tab/inline-size}.ZeJClG_content{box-sizing:border-box;width:100%;min-width:0;padding-inline:clamp(12px, 6cqi, var(--wakatime-tab-inline-padding));flex-direction:column;display:flex}.ZeJClG_toolbar{flex-wrap:wrap;align-items:center;gap:8px 10px;min-width:0;display:flex}.ZeJClG_toolbarEnd{flex:none;margin-left:auto}.ZeJClG_statusLine{align-items:center;gap:8px;min-width:0;display:inline-flex}.ZeJClG_statusText{text-overflow:ellipsis;white-space:nowrap;min-width:0;overflow:hidden}.ZeJClG_section{flex-direction:column;gap:10px;min-width:0;padding:14px 0;display:flex}.ZeJClG_section+.ZeJClG_section{border-top:.5px solid var(--dsw-alias-border-l2)}.ZeJClG_sectionHead{flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px 12px;min-width:0;display:flex}.ZeJClG_sectionTitle{font:var(--dsw-font-s-strong-14);color:var(--dsw-alias-label-primary);margin:0}.ZeJClG_actions{flex-wrap:wrap;flex:none;justify-content:flex-end;align-items:center;gap:6px 8px;display:flex}.ZeJClG_tag{corner-shape:round;font:var(--dsw-font-xxxs-strong-11);white-space:nowrap;border-radius:999px;align-items:center;padding:1px 8px;display:inline-flex}.ZeJClG_tag[data-tone=success]{background:color-mix(in srgb, var(--dsw-alias-state-success-primary) 10%, transparent);color:var(--dsw-alias-state-success-primary)}.ZeJClG_tag[data-tone=outline]{border:.5px solid var(--dsw-alias-border-l4);color:var(--dsw-alias-label-tertiary)}.ZeJClG_tag[data-tone=danger]{background:color-mix(in srgb, var(--dsw-alias-state-error-primary) 10%, transparent);color:var(--dsw-alias-state-error-primary)}.ZeJClG_banner{border:.5px solid var(--dsw-alias-state-error-primary);border-radius:var(--dsw-radius-md);color:var(--dsw-alias-label-secondary);font:var(--dsw-font-xxs-12);flex-direction:column;gap:2px;margin:8px 0 0;padding:8px 12px;display:flex}.ZeJClG_bannerTitle{color:var(--dsw-alias-state-error-primary);font:var(--dsw-font-xxs-strong-12)}.ZeJClG_muted{font:var(--dsw-font-xxs-12);color:var(--dsw-alias-label-tertiary);margin:0}.ZeJClG_ok{font:var(--dsw-font-xxs-12);color:var(--dsw-alias-state-success-primary);margin:0}.ZeJClG_error{font:var(--dsw-font-xxs-12);color:var(--dsw-alias-state-error-primary);margin:0}.ZeJClG_button{box-sizing:border-box;border-radius:var(--dsw-radius-md);cursor:pointer;font:var(--dsw-font-s-14);color:var(--dsw-alias-label-primary);background:0 0;border:none;justify-content:center;align-items:center;gap:4px;height:36px;padding:0 14px;display:inline-flex}.ZeJClG_button:disabled{cursor:not-allowed;opacity:.4}.ZeJClG_button:focus-visible{outline:var(--dsw-focus-ring-width) solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));outline-offset:1px}.ZeJClG_buttonSm{height:28px;font:var(--dsw-font-xxs-12);border-radius:var(--dsw-radius-sm);padding:0 10px}.ZeJClG_buttonPrimary{background:var(--dsw-alias-button-primary-fill);color:var(--dsw-alias-label-primary-foreground)}.ZeJClG_buttonPrimary:hover:not(:disabled){background:var(--dsw-alias-button-primary-hover)}.ZeJClG_buttonOutline{border:.5px solid var(--dsw-alias-border-l3);background:0 0}.ZeJClG_buttonOutline:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover)}.ZeJClG_buttonDanger{background:var(--dsw-alias-state-error-primary);color:var(--dsw-alias-label-primary-foreground)}.ZeJClG_buttonDanger:hover:not(:disabled){opacity:.9}.ZeJClG_table{border-spacing:0;width:100%;min-width:0;font:var(--dsw-font-xxs-12);font-size:calc(var(--dsw-font-xxs-12-font-size) * var(--wakatime-table-font-scale));line-height:calc(var(--dsw-font-xxs-12-line-height) * var(--wakatime-table-font-scale));color:var(--dsw-alias-label-primary)}.ZeJClG_table th{box-sizing:border-box;border-bottom:.5px solid var(--dsw-alias-border-l2);height:40px;font:var(--dsw-font-xxs-strong-12);font-size:calc(var(--dsw-font-xxs-strong-12-font-size) * var(--wakatime-table-font-scale));line-height:calc(var(--dsw-font-xxs-strong-12-line-height) * var(--wakatime-table-font-scale));color:var(--dsw-alias-label-tertiary);text-align:center;white-space:nowrap;padding:0 8px}.ZeJClG_table td{box-sizing:border-box;border-bottom:.5px solid var(--dsw-alias-border-l1);text-align:center;text-overflow:ellipsis;white-space:nowrap;height:40px;padding:0 8px;overflow:hidden}.ZeJClG_table tbody tr:hover{background:var(--dsw-alias-interactive-bg-hover)}.ZeJClG_table tbody tr:last-child td{border-bottom:none}.ZeJClG_table[data-bordered=true]{border-collapse:separate;border-spacing:0;border:.5px solid var(--dsw-alias-border-l1);border-radius:var(--dsw-radius-md);overflow:hidden}.ZeJClG_table[data-bordered=true] th,.ZeJClG_table[data-bordered=true] td{border-right:.5px solid var(--dsw-alias-border-l1);border-bottom:.5px solid var(--dsw-alias-border-l1)}.ZeJClG_table[data-bordered=true] th{border-color:var(--dsw-alias-border-l2)}.ZeJClG_table[data-bordered=true] tr>:last-child{border-right:none}.ZeJClG_statsTable{table-layout:fixed}.ZeJClG_statsTable col:first-child{width:34%}.ZeJClG_statsTable col:nth-child(2){width:26%}.ZeJClG_statsTable col:nth-child(3){width:40%}.ZeJClG_statsTable td{vertical-align:middle;min-height:40px;padding:7px 8px}.ZeJClG_statsTable td[data-column=metric]{color:var(--dsw-alias-label-secondary)}.ZeJClG_statsTable td[data-column=value]{font:var(--dsw-font-s-strong-14);font-size:calc(var(--dsw-font-s-strong-14-font-size) * var(--wakatime-table-font-scale));line-height:calc(var(--dsw-font-s-strong-14-line-height) * var(--wakatime-table-font-scale));font-variant-numeric:tabular-nums;color:var(--dsw-alias-label-primary)}.ZeJClG_statsTable td[data-column=note]{color:var(--dsw-alias-label-tertiary);white-space:normal}.ZeJClG_logsTable{table-layout:fixed}.ZeJClG_logsTable col:first-child{width:26%}.ZeJClG_logsTable col:nth-child(2),.ZeJClG_logsTable col:nth-child(3){width:12%}.ZeJClG_logsTable col:nth-child(4){width:40%}.ZeJClG_logsTable col:nth-child(5){width:10%}.ZeJClG_logsTable td[data-column=action]{padding:0 6px}.ZeJClG_logsTable td[data-column=detail]{vertical-align:middle;white-space:normal;overflow-wrap:anywhere;min-height:40px;padding:7px 8px}.ZeJClG_field{flex-direction:column;gap:6px;min-width:0;display:flex}.ZeJClG_field+.ZeJClG_field{border-top:.5px solid var(--dsw-alias-border-l2);margin-top:12px;padding-top:12px}.ZeJClG_fieldLabel{font:var(--dsw-font-xs-strong-13);color:var(--dsw-alias-label-primary)}.ZeJClG_row{align-items:center;gap:12px;min-width:0;display:flex}.ZeJClG_input{border:.5px solid var(--dsw-alias-border-l4);border-radius:var(--dsw-radius-md);background:var(--dsw-alias-bg-layer-3);height:34px;font:var(--dsw-font-xs-13);color:var(--dsw-alias-label-primary);padding:0 12px}.ZeJClG_input:focus-visible{border-color:var(--dsw-alias-state-business-primary);outline:none}.ZeJClG_segmented{border:.5px solid var(--dsw-alias-border-l4);border-radius:var(--dsw-radius-md);background:var(--dsw-alias-interactive-bg-hover-solid);grid-auto-columns:1fr;grid-auto-flow:column;padding:2px;display:grid;position:relative}.ZeJClG_segmentKnob{box-sizing:border-box;width:calc((100% - 4px) / var(--segment-count,2));transform:translateX(calc(var(--segment-index,0) * 100%));border:.5px solid var(--dsw-alias-border-l3);border-radius:var(--dsw-radius-sm);background:var(--dsw-alias-button-elevated-fill);box-shadow:var(--dsw-shadow-lv2);transition:transform .16s;position:absolute;top:2px;bottom:2px;left:2px}.ZeJClG_segment{z-index:1;height:28px;font:var(--dsw-font-xs-13);color:var(--dsw-alias-label-secondary);white-space:nowrap;cursor:pointer;background:0 0;border:none;padding:0 12px;transition:color .12s;position:relative}.ZeJClG_segment[data-active=true]{color:var(--dsw-alias-label-primary)}.ZeJClG_segment:focus-visible{outline:var(--dsw-focus-ring-width) solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));outline-offset:1px;border-radius:var(--dsw-radius-sm)}.ZeJClG_input::placeholder{color:var(--dsw-alias-label-dimmed)}.ZeJClG_inputNarrow{flex:0 120px;min-width:72px}.ZeJClG_credentialRow{flex-wrap:wrap;align-items:center;gap:8px;min-width:0;display:flex}.ZeJClG_credentialRow .ZeJClG_input{flex:180px;min-width:0}.ZeJClG_switch{box-sizing:border-box;corner-shape:round;background:var(--dsw-alias-border-l3);cursor:pointer;border:0;border-radius:999px;flex:none;width:36px;height:20px;padding:2px;position:relative}.ZeJClG_switch[aria-checked=true]{background:var(--dsw-alias-brand-primary)}.ZeJClG_switch:disabled{cursor:default;opacity:.5}.ZeJClG_switch:focus-visible{outline:var(--dsw-focus-ring-width) solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));outline-offset:2px}.ZeJClG_thumb{corner-shape:round;background:var(--dsw-alias-label-primary-foreground);border-radius:50%;width:16px;height:16px;transition:transform .12s;display:block}.ZeJClG_switch[aria-checked=false] .ZeJClG_thumb{background:var(--dsw-alias-switch-thumb)}.ZeJClG_switch[aria-checked=true] .ZeJClG_thumb{transform:translate(16px)}@media (prefers-reduced-motion:reduce){.ZeJClG_thumb{transition:none}}.ZeJClG_disclosure{flex-direction:column;width:100%;min-width:0;display:flex}.ZeJClG_disclosureRow{width:100%;min-width:0;height:24px;color:var(--dsw-alias-label-tertiary);font:inherit;text-align:left;cursor:pointer;background:0 0;border:none;align-items:center;gap:6px;padding:0;transition:color .1s;display:flex;position:relative}.ZeJClG_disclosureRow:hover{color:var(--dsw-alias-label-secondary)}.ZeJClG_disclosureRow:focus-visible{outline:var(--dsw-focus-ring-width) solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));outline-offset:1px;border-radius:var(--dsw-radius-xs)}.ZeJClG_disclosureTitle{font:var(--dsw-font-xxs-12);color:inherit}.ZeJClG_chevron{color:inherit;flex:none;transition:transform .12s;transform:rotate(-90deg)}.ZeJClG_disclosureRow[aria-expanded=true] .ZeJClG_chevron{transform:none}.ZeJClG_disclosureBody{min-width:0;padding-top:8px}.ZeJClG_legacyRow{box-sizing:border-box;width:100%;min-width:0;color:var(--dsw-alias-state-error-primary);font:var(--dsw-font-xxs-12);text-align:left;cursor:pointer;background:0 0;border:none;margin:0;padding:0 0 6px;transition:opacity .1s;display:block}.ZeJClG_legacyRow:hover:not(:disabled){text-decoration:underline}.ZeJClG_legacyRow:disabled{cursor:default;opacity:.6}.ZeJClG_legacyRow:focus-visible{outline:var(--dsw-focus-ring-width) solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));outline-offset:1px;border-radius:var(--dsw-radius-xs)}.ZeJClG_toast{z-index:1100;pointer-events:none;border-radius:var(--dsw-radius-lg);background:var(--dsw-alias-toast-bg);width:max-content;max-width:min(640px,100vw - 48px);color:var(--dsw-alias-toast-label);font:var(--dsw-font-s-14);box-shadow:var(--dsw-shadow-lv3);animation:ZeJClG_dsh-toast-in .16s ease-out, ZeJClG_dsh-toast-fade 1s ease var(--dsh-toast-hold,3s) forwards;align-items:center;gap:10px;padding:12px 16px;display:flex;position:fixed;top:40px;left:50%;transform:translate(-50%)}.ZeJClG_toastText{min-width:0}.ZeJClG_toastDot{background:var(--dsw-alias-label-tertiary);border-radius:50%;flex:none;width:8px;height:8px}.ZeJClG_toast[data-kind=ok] .ZeJClG_toastDot{background:var(--dsw-alias-state-success-primary)}.ZeJClG_toast[data-kind=error] .ZeJClG_toastDot{background:var(--dsw-alias-state-error-primary)}.ZeJClG_toast[data-kind=info] .ZeJClG_toastDot{background:var(--dsw-alias-state-business-primary)}@keyframes ZeJClG_dsh-toast-in{0%{opacity:0;transform:translate(-50%,-6px)}to{opacity:1;transform:translate(-50%)}}@keyframes ZeJClG_dsh-toast-fade{to{opacity:0;visibility:hidden}}@media (prefers-reduced-motion:reduce){.ZeJClG_toast{animation:ZeJClG_dsh-toast-fade 1s ease var(--dsh-toast-hold,3s) forwards}}@container ZeJClG_wakatime-tab (width<=640px){.ZeJClG_section{gap:8px}.ZeJClG_statsTable col:first-child{width:36%}.ZeJClG_statsTable col:nth-child(2){width:28%}.ZeJClG_statsTable col:nth-child(3){width:36%}.ZeJClG_logsTable col:first-child{width:24%}.ZeJClG_logsTable col:nth-child(2),.ZeJClG_logsTable col:nth-child(3){width:11%}.ZeJClG_logsTable col:nth-child(4){width:42%}.ZeJClG_logsTable col:nth-child(5){width:12%}.ZeJClG_statsTable td[data-column=metric]{white-space:normal}.ZeJClG_logsTable td{white-space:normal;height:auto;padding:7px 8px}.ZeJClG_logsTable td:nth-child(4){overflow-wrap:anywhere}}@container ZeJClG_wakatime-tab (width<=460px){.ZeJClG_statsTable col:first-child{width:40%}.ZeJClG_statsTable col:nth-child(2),.ZeJClG_statsTable col:nth-child(3){width:30%}.ZeJClG_logsTable col:first-child{width:22%}.ZeJClG_logsTable col:nth-child(2),.ZeJClG_logsTable col:nth-child(3){width:10%}.ZeJClG_logsTable col:nth-child(4){width:44%}.ZeJClG_logsTable col:nth-child(5){width:14%}.ZeJClG_statsTable td[data-column=value]{white-space:normal;overflow-wrap:anywhere}.ZeJClG_table th,.ZeJClG_table td{padding:0 6px}.ZeJClG_statsTable td,.ZeJClG_logsTable td{padding:6px}}.ZeJClG_configGrid{grid-template-columns:repeat(2,minmax(0,1fr));align-items:start;gap:18px 28px;display:grid}.ZeJClG_configGroup{flex-direction:column;gap:10px;min-width:0;display:flex}.ZeJClG_groupTitle{font-size:var(--dsw-font-xxs-12);color:var(--dsw-alias-label-secondary);letter-spacing:.02em;font-weight:600}@container ZeJClG_wakatime-tab (width<=560px){.ZeJClG_configGrid{grid-template-columns:minmax(0,1fr)}}";
		const tagId = "dsh-wakatime-plugin/WakatimeTab.module.css";
		if (typeof document !== "undefined" && document.querySelector("style[data-plugin-css=" + JSON.stringify(tagId) + "]") === null) {
			const tag = document.createElement("style");
			tag.dataset.plugin = "dsh-wakatime-plugin";
			tag.dataset.pluginCss = tagId;
			tag.textContent = css;
			document.head.appendChild(tag);
		}
		var WakatimeTab_module_css_default = {
			"thumb": "ZeJClG_thumb",
			"error": "ZeJClG_error",
			"table": "ZeJClG_table",
			"statusLine": "ZeJClG_statusLine",
			"dsh-toast-in": "ZeJClG_dsh-toast-in",
			"buttonPrimary": "ZeJClG_buttonPrimary",
			"buttonOutline": "ZeJClG_buttonOutline",
			"toastText": "ZeJClG_toastText",
			"section": "ZeJClG_section",
			"buttonSm": "ZeJClG_buttonSm",
			"input": "ZeJClG_input",
			"legacyRow": "ZeJClG_legacyRow",
			"configGrid": "ZeJClG_configGrid",
			"toolbarEnd": "ZeJClG_toolbarEnd",
			"configGroup": "ZeJClG_configGroup",
			"disclosureRow": "ZeJClG_disclosureRow",
			"banner": "ZeJClG_banner",
			"fieldLabel": "ZeJClG_fieldLabel",
			"muted": "ZeJClG_muted",
			"ok": "ZeJClG_ok",
			"bannerTitle": "ZeJClG_bannerTitle",
			"statsTable": "ZeJClG_statsTable",
			"segmented": "ZeJClG_segmented",
			"disclosureBody": "ZeJClG_disclosureBody",
			"segment": "ZeJClG_segment",
			"groupTitle": "ZeJClG_groupTitle",
			"switch": "ZeJClG_switch",
			"column": "ZeJClG_column",
			"logsTable": "ZeJClG_logsTable",
			"statusText": "ZeJClG_statusText",
			"tab": "ZeJClG_tab",
			"field": "ZeJClG_field",
			"credentialRow": "ZeJClG_credentialRow",
			"toast": "ZeJClG_toast",
			"dsh-toast-fade": "ZeJClG_dsh-toast-fade",
			"chevron": "ZeJClG_chevron",
			"row": "ZeJClG_row",
			"tag": "ZeJClG_tag",
			"sectionTitle": "ZeJClG_sectionTitle",
			"segmentKnob": "ZeJClG_segmentKnob",
			"content": "ZeJClG_content",
			"toastDot": "ZeJClG_toastDot",
			"buttonDanger": "ZeJClG_buttonDanger",
			"actions": "ZeJClG_actions",
			"wakatime-tab": "ZeJClG_wakatime-tab",
			"toolbar": "ZeJClG_toolbar",
			"sectionHead": "ZeJClG_sectionHead",
			"button": "ZeJClG_button",
			"inputNarrow": "ZeJClG_inputNarrow",
			"disclosure": "ZeJClG_disclosure",
			"disclosureTitle": "ZeJClG_disclosureTitle"
		};
		//#endregion
		//#region src/client/WakatimeTab.tsx
		const STATUS_PATH = WEB_STATUS_PATH;
		const CONFIG_PATH = WEB_CONFIG_PATH;
		const CREDENTIAL_PATH = WEB_CREDENTIAL_PATH;
		const CREDENTIAL_CLEAR_PATH = WEB_CREDENTIAL_CLEAR_PATH;
		const LOGS_PATH = WEB_LOGS_PATH;
		const SYNC_PATH = WEB_SYNC_PATH;
		const RETRY_PATH = WEB_RETRY_PATH;
		const MIGRATE_PATH = WEB_MIGRATE_PATH;
		/** 清除确认与提示停留时长:与官方 Toast 默认一致(1000ms 淡出另计) */
		const CONFIRM_MS = 3e3;
		const NOTICE_MS = 3e3;
		/** 云端同步本地缓存时长(与服务端 SYNC_CACHE_TTL_MS 对齐):
		*  切换标签页会重新挂载组件,缓存命中时直接用上次结果,不再请求云端 */
		const CLOUD_CACHE_MS = 3e5;
		let lastSyncAt = 0;
		function syncedRecently() {
			return Date.now() - lastSyncAt < CLOUD_CACHE_MS;
		}
		function markSynced() {
			lastSyncAt = Date.now();
		}
		function clearSynced() {
			lastSyncAt = 0;
		}
		/** 紧凑次级按钮类名(官方 Button sm + outline) */
		const compactButton = `${WakatimeTab_module_css_default.button} ${WakatimeTab_module_css_default.buttonSm} ${WakatimeTab_module_css_default.buttonOutline}`;
		/** 配置子页容器 id(供右上角按钮 aria-controls 指向) */
		const CONFIG_PANEL_ID = "wakatime-config-panel";
		/**
		* 渲染 wakatime 标签页。
		* @param props - 框架座位:t 为 locale 座位,会话座位不消费。
		* @returns 战绩表、双槽凭证管理区、上报日志区与配置视图。
		*/
		function WakatimeTab({ t }) {
			const [data, setData] = (0, react.useState)(null);
			const [draft, setDraft] = (0, react.useState)(null);
			const [slotInputs, setSlotInputs] = (0, react.useState)({
				write: "",
				read: ""
			});
			const [logs, setLogs] = (0, react.useState)([]);
			const [logsOpen, setLogsOpen] = (0, react.useState)(false);
			const [loadError, setLoadError] = (0, react.useState)();
			const [notice, setNotice] = (0, react.useState)();
			const [savingSlot, setSavingSlot] = (0, react.useState)(void 0);
			const [tick, setTick] = (0, react.useState)(0);
			const reloadSeq = (0, react.useRef)(0);
			const pendingPatch = (0, react.useRef)(/* @__PURE__ */ new Set());
			const [cloudState, setCloudState] = (0, react.useState)("idle");
			const [syncError, setSyncError] = (0, react.useState)(void 0);
			const [retryingId, setRetryingId] = (0, react.useState)(void 0);
			const [migrating, setMigrating] = (0, react.useState)(false);
			const [clearConfirm, setClearConfirm] = (0, react.useState)(false);
			const [configOpen, setConfigOpen] = (0, react.useState)(false);
			const configToggleRef = (0, react.useRef)(null);
			(0, react.useEffect)(() => {
				if (!clearConfirm) return;
				const timer = setTimeout(() => {
					setClearConfirm(false);
				}, CONFIRM_MS);
				return () => clearTimeout(timer);
			}, [clearConfirm]);
			const configFocusReady = (0, react.useRef)(false);
			(0, react.useEffect)(() => {
				if (!configFocusReady.current) {
					configFocusReady.current = true;
					return;
				}
				if (!configOpen) configToggleRef.current?.focus();
			}, [configOpen]);
			(0, react.useEffect)(() => {
				if (!configOpen) return;
				const onKeyDown = (event) => {
					if (event.key !== "Escape") return;
					event.stopPropagation();
					setConfigOpen(false);
				};
				window.addEventListener("keydown", onKeyDown, true);
				return () => {
					window.removeEventListener("keydown", onKeyDown, true);
				};
			}, [configOpen]);
			const clearCredentials = () => {
				if (!clearConfirm) {
					setClearConfirm(true);
					return;
				}
				setClearConfirm(false);
				fetch(CREDENTIAL_CLEAR_PATH, {
					method: "POST",
					headers: { "content-type": "application/json" },
					body: "{}"
				}).then(async (response) => {
					const body = await response.json().catch(() => ({}));
					if (!response.ok || body.ok === false) throw new Error(body.error ?? `HTTP ${response.status}`);
					clearSynced();
					setCloudState("idle");
					const skipped = body.skipped ?? [];
					setNotice(skipped.length === 0 ? {
						kind: "ok",
						text: t("credential.cleared")
					} : {
						kind: "info",
						text: t("credential.clearSkipped") + ": " + skipped.map((slot) => slot === "write" ? t("status.slotWrite") : t("status.slotRead")).join(" / ")
					});
					setTick((value) => value + 1);
				}).catch((error) => {
					const code = error instanceof Error ? error.message : "";
					if (code === "config_readonly") {
						setNotice({
							kind: "error",
							text: t("credential.errConfigReadonly")
						});
						return;
					}
					if (code === "persist_failed") {
						setNotice({
							kind: "error",
							text: t("credential.errPersistFailed")
						});
						return;
					}
					setNotice({
						kind: "error",
						text: code === "env_locked" ? t("credential.errEnvLocked") : t("credential.clearFailed")
					});
				});
			};
			const syncCloud = (force = false) => {
				if (!force && cloudState === "syncing") return;
				setCloudState("syncing");
				fetch(SYNC_PATH, {
					cache: "no-store",
					headers: {
						[SYNC_CLIENT_HEADER]: "1",
						...force ? { [SYNC_FORCE_HEADER]: "1" } : {}
					}
				}).then((response) => response.json()).then((result) => {
					if (result.ok && result.data) {
						markSynced();
						setData((previous) => previous ? {
							...previous,
							stats: result.data
						} : previous);
						setCloudState("idle");
						setSyncError(void 0);
					} else {
						setCloudState("error");
						setSyncError(result.error === "credential not configured" ? t("cloud.errNoCredential") : result.error === "credential rejected" ? t("cloud.errRejected") : t("cloud.errFailed"));
					}
				}).catch(() => {
					setCloudState("error");
					setSyncError(t("cloud.errFailed"));
				});
			};
			const retryLog = (id) => {
				if (retryingId !== void 0) return;
				setRetryingId(id);
				fetch(RETRY_PATH, {
					method: "POST",
					headers: { "content-type": "application/json" },
					body: JSON.stringify({ id })
				}).then(async (response) => {
					if (response.status === 404) {
						setNotice({
							kind: "info",
							text: t("logs.retryUnavailable")
						});
						return;
					}
					if (response.status === 503) {
						setNotice({
							kind: "info",
							text: t("logs.retryBusy")
						});
						setTick((value) => value + 1);
						return;
					}
					if (!response.ok) throw new Error(`HTTP ${response.status}`);
					setTick((value) => value + 1);
				}).catch((error) => {
					setNotice({
						kind: "error",
						text: t("logs.retryFailed") + transportSuffix(error.message)
					});
				}).finally(() => {
					setRetryingId(void 0);
				});
			};
			const migrateLegacy = () => {
				if (migrating) return;
				setMigrating(true);
				fetch(MIGRATE_PATH, {
					method: "POST",
					headers: { "content-type": "application/json" },
					body: "{}"
				}).then(async (response) => {
					const body = await response.json().catch(() => ({}));
					if (!response.ok || body.ok === false) throw new Error(body.error ?? `HTTP ${response.status}`);
					clearSynced();
					setCloudState("idle");
					setNotice({
						kind: "ok",
						text: t("logs.legacyDone")
					});
					setTick((value) => value + 1);
				}).catch(() => {
					setNotice({
						kind: "error",
						text: t("logs.legacyFailed")
					});
				}).finally(() => {
					setMigrating(false);
				});
			};
			const credentialErrorText = (code) => {
				if (code === "empty") return t("credential.errEmpty");
				if (code === "client_secret") return t("credential.errClientSecret");
				if (code === "api_key_format") return t("credential.errApiKeyFormat");
				if (code === "oauth_format") return t("credential.errOauthFormat");
				if (code === "wrong_slot") return t("credential.errWrongSlot");
				if (code === "unknown_format") return t("credential.errUnknownFormat");
				if (code === "env_locked") return t("credential.errEnvLocked");
				if (code === "write_scope") return t("credential.errWriteScope");
				if (code === "read_scope") return t("credential.errReadScope");
				if (code === "network") return t("credential.errNetwork");
				if (code === "different_account") return t("credential.errDifferentAccount");
				if (code === "config_readonly") return t("credential.errConfigReadonly");
				if (code === "persist_failed") return t("credential.errPersistFailed");
				return t("credential.errInvalid");
			};
			const reload = () => {
				const seq = reloadSeq.current + 1;
				reloadSeq.current = seq;
				setLoadError(void 0);
				fetch(STATUS_PATH, {
					cache: "no-store",
					headers: { [SYNC_CLIENT_HEADER]: "1" }
				}).then((response) => {
					if (!response.ok) throw new Error(`HTTP ${response.status}`);
					return response.json();
				}).then((next) => {
					if (seq !== reloadSeq.current) return;
					if (typeof next !== "object" || next === null || typeof next.config !== "object" || next.config === null || typeof next.stats !== "object" || next.stats === null) throw new Error("unexpected status payload");
					setData(next);
					if (pendingPatch.current.size === 0) setDraft(fromConfig(next.config));
					if (next.read.configured && !syncedRecently()) syncCloud();
				}).catch((error) => {
					if (seq !== reloadSeq.current) return;
					setLoadError(error.message);
					if (data !== null) setNotice({
						kind: "error",
						text: t("state.loadFailed")
					});
				});
				fetch(LOGS_PATH, {
					cache: "no-store",
					headers: { [SYNC_CLIENT_HEADER]: "1" }
				}).then(async (response) => {
					if (!response.ok) throw new Error(`HTTP ${response.status}`);
					const body = await response.json();
					return Array.isArray(body) ? body : null;
				}).then((next) => {
					if (seq !== reloadSeq.current) return;
					if (next !== null) setLogs(next);
				}).catch(() => {});
			};
			(0, react.useEffect)(() => {
				reload();
			}, [tick]);
			const describeLogError = (error) => {
				if (error === void 0 || error === "") return "";
				if (/scope|permission|unauthor|credential|api key|token|401/i.test(error)) return t("logs.errCredential");
				if (/status 429|rate limit/i.test(error)) return t("logs.errRateLimit");
				if (/non-JSON/i.test(error) || /status (400|404|413|422)/i.test(error)) return t("logs.errPayload");
				if (/network|timeout|ENOTFOUND|ECONN|fetch failed|5\d\d|^HTTP \d{3}$/i.test(error)) return t("logs.errNetwork");
				return t("logs.errUnknown");
			};
			const invalidValueSuffix = (message) => {
				switch (message.split("|")[1] ?? "") {
					case "enabled": return `: ${t("config.enabled")}`;
					case "reportInterval": return `: ${t("config.reportInterval")}`;
					case "reportEnabled": return `: ${t("config.reportEnabled")}`;
					case "includeTokens": return `: ${t("config.includeTokens")}`;
					case "includePrompts": return `: ${t("config.includePrompts")}`;
					case "debug": return `: ${t("config.debug")}`;
					case "tableBorders": return `: ${t("config.tableBorders")}`;
					case "digitGrouping": return `: ${t("config.digitGrouping")}`;
					default: return "";
				}
			};
			const transportSuffix = (message) => {
				const matched = /^HTTP (\d{3})$/.exec(message.trim());
				return matched === null ? "" : ` (HTTP ${matched[1]})`;
			};
			(0, react.useEffect)(() => {
				if (!notice) return;
				const timer = setTimeout(() => {
					setNotice(void 0);
				}, NOTICE_MS);
				return () => clearTimeout(timer);
			}, [notice]);
			const patch = (key, value) => {
				if (!pendingPatch.current.has(key) && data !== null && data.config[key] === value) return;
				pendingPatch.current.add(key);
				setDraft((previous) => previous ? {
					...previous,
					[key]: value
				} : previous);
				setNotice(void 0);
				fetch(CONFIG_PATH, {
					method: "POST",
					headers: { "content-type": "application/json" },
					body: JSON.stringify({ [key]: value })
				}).then(async (response) => {
					if (!response.ok) {
						const body = await response.json().catch(() => null);
						const code = typeof body?.error === "string" ? body.error : "";
						if (code === "config_readonly") throw new Error("config_readonly");
						if (code === "invalid-value") {
							const field = typeof body?.field === "string" ? body.field : "";
							throw new Error("invalid_value|" + field);
						}
						throw new Error(`HTTP ${response.status}`);
					}
					pendingPatch.current.delete(key);
					setTick((value) => value + 1);
				}).catch((error) => {
					const message = error.message;
					const text = message === "config_readonly" ? t("config.errReadonly") : message.startsWith("invalid_value") ? t("config.invalidValue") + invalidValueSuffix(message) : t("config.saveFailed") + transportSuffix(message);
					setNotice({
						kind: "error",
						text
					});
					pendingPatch.current.delete(key);
					setTick((value) => value + 1);
				});
			};
			const draftOnly = (key, value) => {
				setDraft((previous) => previous ? {
					...previous,
					[key]: value
				} : previous);
			};
			const saveCredential = (slot) => {
				if (savingSlot !== void 0) return;
				const value = slotInputs[slot].trim();
				const detection = detectSlotCredential(value, slot);
				if (!detection.ok) {
					setNotice({
						kind: "error",
						text: credentialErrorText(detection.reason === "unknown" ? "unknown_format" : detection.reason)
					});
					return;
				}
				setSavingSlot(slot);
				setNotice(void 0);
				let localized = false;
				fetch(CREDENTIAL_PATH, {
					method: "POST",
					headers: { "content-type": "application/json" },
					body: JSON.stringify({
						slot,
						secret: value
					})
				}).then(async (response) => {
					const result = await response.json();
					if (!response.ok || !result.ok) {
						localized = true;
						throw new Error(credentialErrorText(result.error));
					}
					return result;
				}).then((result) => {
					setSlotInputs((previous) => ({
						...previous,
						[slot]: ""
					}));
					const saved = result.replaced ? t("credential.replaced") : t("credential.added");
					setNotice(result.paired === false ? {
						kind: "info",
						text: saved + " · " + t("credential.partial")
					} : {
						kind: "ok",
						text: saved
					});
					clearSynced();
					setCloudState("idle");
					setTick((value) => value + 1);
				}).catch((error) => {
					const message = error.message;
					setNotice({
						kind: "error",
						text: localized ? message : t("credential.saveFailed") + transportSuffix(message)
					});
				}).finally(() => {
					setSavingSlot(void 0);
				});
			};
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				className: WakatimeTab_module_css_default.tab,
				children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
					className: WakatimeTab_module_css_default.column,
					children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: WakatimeTab_module_css_default.content,
						children: [loadError !== void 0 && data === null ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
							role: "status",
							children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("p", {
								className: WakatimeTab_module_css_default.error,
								children: [t("state.loadFailed"), transportSuffix(loadError ?? "")]
							}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
								type: "button",
								className: compactButton,
								onClick: () => setTick((value) => value + 1),
								children: t("action.refresh")
							})]
						}) : null, data === null || draft === null ? loadError === void 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
							className: WakatimeTab_module_css_default.muted,
							children: t("state.loading")
						}) : null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)(WakatimePanels, {
							t,
							data,
							draft,
							logs,
							logsOpen,
							cloudState,
							syncError,
							retryingId,
							migrating,
							slotInputs,
							savingSlot,
							clearConfirm,
							configOpen,
							configToggleRef,
							describeLogError,
							onToggleLogs: () => {
								setLogsOpen(!logsOpen);
							},
							onToggleConfig: () => {
								setConfigOpen(!configOpen);
							},
							onRefresh: () => {
								setTick((value) => value + 1);
							},
							onSync: () => {
								syncCloud(true);
							},
							onRetry: retryLog,
							onMigrate: migrateLegacy,
							onClearCredentials: clearCredentials,
							onSlotInput: (slot, value) => {
								setSlotInputs((previous) => ({
									...previous,
									[slot]: value
								}));
							},
							onSaveSlot: saveCredential,
							onPatch: patch,
							onDraft: draftOnly
						})]
					})
				}), notice ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
					className: WakatimeTab_module_css_default.toast,
					role: "status",
					"data-kind": notice.kind,
					children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						className: WakatimeTab_module_css_default.toastDot,
						"aria-hidden": "true"
					}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						className: WakatimeTab_module_css_default.toastText,
						children: notice.text
					})]
				}) : null]
			});
		}
		/**
		* 渲染主视图(只读账号状态 + 战绩 → 上报记录)或配置视图(凭证管理 → 上报参数)。
		* 战绩为独立表格;分区之间用分隔线区分,不自建卡片;
		* 右上角按钮在两个视图之间切换 tab 内容(ESC 切回主视图)。
		* @param props - 数据、草稿与回调集合。
		* @returns 当前视图内容。
		*/
		function WakatimePanels(props) {
			const { t, data, draft, logs, logsOpen, cloudState, syncError } = props;
			const { slotInputs, savingSlot, clearConfirm } = props;
			const { configOpen, configToggleRef } = props;
			const { describeLogError, onToggleLogs, onRefresh, onSync, onRetry, onMigrate, onClearCredentials, onToggleConfig } = props;
			const { onSlotInput, onSaveSlot, onPatch, onDraft } = props;
			const view = data.stats;
			const bordered = draft.tableBorders ? "true" : "false";
			const groupSize = DIGIT_GROUP_SIZES[draft.digitGrouping];
			const syncFailure = cloudState === "error" ? syncError ?? t("cloud.failed") : "";
			const cloudMeta = view.cloud ? `${t("cloud.syncedAt")}: ${formatTime(view.cloud.syncedAt)}${syncFailure === "" ? "" : ` · ${syncFailure}`}` : syncFailure === "" ? t("cloud.never") : syncFailure;
			const logStateText = (entry) => {
				if (entry.ok) return t("logs.success");
				return entry.state === "retried" ? t("logs.retried") : t("logs.failed");
			};
			const logDetail = (entry) => {
				const reason = describeLogError(entry.error);
				const base = entry.detail ?? entry.entity ?? "";
				const attempts = entry.attempts === void 0 ? "" : t("logs.attempts").replace("{n}", String(entry.attempts));
				const content = base === "" ? attempts : attempts === "" ? base : `${base} · ${attempts}`;
				if (reason === "") return content;
				return content === "" ? reason : `${reason} · ${content}`;
			};
			const toggleButton = /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
				type: "button",
				ref: configToggleRef,
				className: `${compactButton} ${WakatimeTab_module_css_default.toolbarEnd}`,
				"aria-expanded": configOpen,
				...configOpen ? { "aria-controls": CONFIG_PANEL_ID } : {},
				onClick: onToggleConfig,
				children: configOpen ? t("config.collapse") : t("config.open")
			});
			const rejected = data.transmission?.rejected ?? null;
			const accountStatus = /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
				className: WakatimeTab_module_css_default.statusLine,
				children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
					className: WakatimeTab_module_css_default.tag,
					"data-tone": rejected !== null ? "danger" : data.configured ? "success" : "outline",
					children: rejected !== null ? t("status.rejectedShort") : data.configured ? t("status.configured") : t("status.notConfigured")
				}), data.configured && data.username ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
					className: `${WakatimeTab_module_css_default.muted} ${WakatimeTab_module_css_default.statusText}`,
					children: t("status.loggedInAs").replace("{name}", data.username)
				}) : null]
			});
			const localErrorText = (reason) => {
				if (reason === "client_secret") return t("credential.errClientSecret");
				if (reason === "api_key_format") return t("credential.errApiKeyFormat");
				if (reason === "oauth_format") return t("credential.errOauthFormat");
				if (reason === "wrong_slot") return t("credential.errWrongSlot");
				return t("credential.errUnknownFormat");
			};
			const writeDetection = detectSlotCredential(slotInputs.write, "write");
			const readDetection = detectSlotCredential(slotInputs.read, "read");
			const writeInputError = slotInputs.write.trim() === "" || writeDetection.ok ? void 0 : localErrorText(writeDetection.reason);
			const readInputError = slotInputs.read.trim() === "" || readDetection.ok ? void 0 : localErrorText(readDetection.reason);
			const slotField = (slot, status, title, placeholder, hint, value, formatOk, errorText) => /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				className: WakatimeTab_module_css_default.field,
				children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						className: WakatimeTab_module_css_default.fieldLabel,
						children: title
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: WakatimeTab_module_css_default.credentialRow,
						children: [
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
								className: WakatimeTab_module_css_default.tag,
								"data-tone": status.configured ? "success" : "outline",
								children: status.configured ? t("status.configured") : t("status.slotMissing")
							}),
							status.maskedSecret === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
								className: WakatimeTab_module_css_default.muted,
								children: status.maskedSecret
							}),
							status.fromEnv ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
								className: WakatimeTab_module_css_default.muted,
								children: t("credential.fromEnv")
							}) : null,
							status.updatedAt === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
								className: WakatimeTab_module_css_default.muted,
								children: [
									t("credential.updatedAt"),
									": ",
									formatTime(status.updatedAt)
								]
							})
						]
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: WakatimeTab_module_css_default.credentialRow,
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
							className: WakatimeTab_module_css_default.input,
							type: "password",
							autoComplete: "off",
							"aria-label": title,
							placeholder,
							value,
							disabled: data.readOnly === true,
							onChange: (event) => {
								onSlotInput(slot, event.target.value);
							}
						}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
							type: "button",
							className: `${WakatimeTab_module_css_default.button} ${WakatimeTab_module_css_default.buttonPrimary}`,
							disabled: savingSlot !== void 0 || !formatOk || data.readOnly === true,
							onClick: () => {
								onSaveSlot(slot);
							},
							children: savingSlot === slot ? t("config.saving") : t("credential.save")
						})]
					}),
					errorText === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
						className: WakatimeTab_module_css_default.error,
						children: errorText
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						className: WakatimeTab_module_css_default.muted,
						children: hint
					})
				]
			});
			const credentialSection = /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("section", {
				id: CONFIG_PANEL_ID,
				className: WakatimeTab_module_css_default.section,
				children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: WakatimeTab_module_css_default.sectionHead,
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("h3", {
							className: WakatimeTab_module_css_default.sectionTitle,
							children: t("credential.title")
						}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
							className: WakatimeTab_module_css_default.actions,
							children: [
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
									className: WakatimeTab_module_css_default.tag,
									"data-tone": data.configured ? "success" : "outline",
									children: data.configured ? t("status.configured") : t("status.notConfigured")
								}),
								data.write.configured || data.read.configured ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
									type: "button",
									className: clearConfirm ? `${WakatimeTab_module_css_default.button} ${WakatimeTab_module_css_default.buttonSm} ${WakatimeTab_module_css_default.buttonDanger}` : compactButton,
									disabled: data.readOnly === true,
									onClick: onClearCredentials,
									children: clearConfirm ? t("credential.clearConfirm") : t("credential.clear")
								}) : null,
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
									type: "button",
									className: compactButton,
									onClick: onRefresh,
									children: t("action.refresh")
								})
							]
						})]
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
						className: WakatimeTab_module_css_default.muted,
						children: t("credential.hintSameAccount")
					}),
					data.username === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("p", {
						className: WakatimeTab_module_css_default.muted,
						children: [
							t("status.account"),
							": ",
							data.username
						]
					}),
					slotField("write", data.write, t("credential.slotWrite"), t("credential.placeholderApiKey"), API_KEY_PAGE_URL, slotInputs.write, writeDetection.ok, writeInputError),
					slotField("read", data.read, t("credential.slotRead"), t("credential.placeholderOauth"), OAUTH_TOKEN_PAGE_URL, slotInputs.read, readDetection.ok, readInputError)
				]
			});
			if (configOpen) return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [
				/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
					className: WakatimeTab_module_css_default.toolbar,
					children: toggleButton
				}),
				credentialSection,
				/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("section", {
					className: WakatimeTab_module_css_default.section,
					children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: WakatimeTab_module_css_default.sectionHead,
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("h3", {
							className: WakatimeTab_module_css_default.sectionTitle,
							children: t("config.title")
						}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
							className: WakatimeTab_module_css_default.muted,
							children: t("config.instantHint")
						})]
					}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: WakatimeTab_module_css_default.configGrid,
						children: [
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: WakatimeTab_module_css_default.configGroup,
								children: [
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
										className: WakatimeTab_module_css_default.groupTitle,
										children: t("config.groupReporting")
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)(ToggleField, {
										label: t("config.enabled"),
										checked: draft.enabled,
										onChange: (value) => {
											onPatch("enabled", value);
										},
										disabled: data.readOnly === true
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)(ToggleField, {
										label: t("config.reportEnabled"),
										checked: draft.reportEnabled,
										onChange: (value) => {
											onPatch("reportEnabled", value);
										},
										disabled: data.readOnly === true
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)(NumberField, {
										label: t("config.reportInterval"),
										value: draft.reportInterval,
										onChange: (value) => {
											onDraft("reportInterval", value);
										},
										onCommit: (value) => {
											onPatch("reportInterval", value);
										},
										disabled: data.readOnly === true,
										max: REPORT_INTERVAL_MAX_SECONDS
									})
								]
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: WakatimeTab_module_css_default.configGroup,
								children: [
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
										className: WakatimeTab_module_css_default.groupTitle,
										children: t("config.groupPayload")
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)(ToggleField, {
										label: t("config.includeTokens"),
										checked: draft.includeTokens,
										onChange: (value) => {
											onPatch("includeTokens", value);
										},
										disabled: data.readOnly === true
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)(ToggleField, {
										label: t("config.includePrompts"),
										checked: draft.includePrompts,
										onChange: (value) => {
											onPatch("includePrompts", value);
										},
										disabled: data.readOnly === true
									})
								]
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: WakatimeTab_module_css_default.configGroup,
								children: [
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
										className: WakatimeTab_module_css_default.groupTitle,
										children: t("config.groupDisplay")
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)(SegmentedField, {
										label: t("config.digitGrouping"),
										value: draft.digitGrouping,
										options: [{
											value: "thousand",
											label: t("config.digitGroupingThousand")
										}, {
											value: "myriad",
											label: t("config.digitGroupingMyriad")
										}],
										onChange: (value) => {
											onPatch("digitGrouping", value === "myriad" ? "myriad" : "thousand");
										},
										disabled: data.readOnly === true
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)(ToggleField, {
										label: t("config.tableBorders"),
										checked: draft.tableBorders,
										onChange: (value) => {
											onPatch("tableBorders", value);
										},
										disabled: data.readOnly === true
									})
								]
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: WakatimeTab_module_css_default.configGroup,
								children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
									className: WakatimeTab_module_css_default.groupTitle,
									children: t("config.groupDiagnostics")
								}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(ToggleField, {
									label: t("config.debug"),
									checked: draft.debug,
									onChange: (value) => {
										onPatch("debug", value);
									},
									disabled: data.readOnly === true
								})]
							})
						]
					})]
				})
			] });
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [
				/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
					className: WakatimeTab_module_css_default.toolbar,
					children: [accountStatus, toggleButton]
				}),
				rejected === null ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
					className: WakatimeTab_module_css_default.banner,
					role: "status",
					children: [
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
							className: WakatimeTab_module_css_default.bannerTitle,
							children: t("status.rejectedTitle")
						}),
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
							title: describeLogError(rejected.message),
							children: t("status.rejectedDetail").replace("{reason}", describeLogError(rejected.message))
						}),
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: t("status.queuedDetail").replace("{n}", String(data.transmission?.queued ?? 0)) })
					]
				}),
				data.readOnly ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
					className: WakatimeTab_module_css_default.banner,
					role: "status",
					children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						className: WakatimeTab_module_css_default.bannerTitle,
						children: t("status.readOnlyTitle")
					}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: t("status.readOnlyDetail") })]
				}) : null,
				data.dataReadOnly ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
					className: WakatimeTab_module_css_default.banner,
					role: "status",
					children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						className: WakatimeTab_module_css_default.bannerTitle,
						children: t("status.dataReadOnlyTitle")
					}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: t("status.dataReadOnlyDetail") })]
				}) : null,
				rejected === null && data.read.configured && !data.write.configured ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
					className: WakatimeTab_module_css_default.banner,
					role: "status",
					children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						className: WakatimeTab_module_css_default.bannerTitle,
						children: t("status.writeSlotMissingTitle")
					}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: t("status.writeSlotMissingDetail") })]
				}) : null,
				rejected === null && data.sameAccount === "different" ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
					className: WakatimeTab_module_css_default.banner,
					role: "status",
					children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						className: WakatimeTab_module_css_default.bannerTitle,
						children: t("status.sameAccountDifferentTitle")
					}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: t("status.queuedDetail").replace("{n}", String(data.transmission?.queued ?? 0)) })]
				}) : null,
				rejected === null && data.configured && data.sameAccount === "unknown" ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
					className: WakatimeTab_module_css_default.banner,
					role: "status",
					children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						className: WakatimeTab_module_css_default.bannerTitle,
						children: t("status.sameAccountTitle")
					}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: data.fromEnv ? t("status.sameAccountEnvDetail") : t("status.sameAccountDetail") })]
				}) : null,
				/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("section", {
					className: WakatimeTab_module_css_default.section,
					children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: WakatimeTab_module_css_default.sectionHead,
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("h3", {
							className: WakatimeTab_module_css_default.sectionTitle,
							children: t("stats.title")
						}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
							className: WakatimeTab_module_css_default.actions,
							children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
								className: WakatimeTab_module_css_default.muted,
								children: [
									cloudMeta,
									" · ",
									t("cloud.range")
								]
							}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
								type: "button",
								className: compactButton,
								disabled: cloudState === "syncing",
								onClick: onSync,
								children: cloudState === "syncing" ? t("cloud.syncing") : t("cloud.sync")
							})]
						})]
					}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("table", {
						className: `${WakatimeTab_module_css_default.table} ${WakatimeTab_module_css_default.statsTable}`,
						"data-bordered": bordered,
						"aria-label": t("stats.title"),
						children: [
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("colgroup", { children: [
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("col", {}),
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("col", {}),
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("col", {})
							] }),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("thead", { children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("tr", { children: [
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("th", {
									scope: "col",
									children: t("stats.colMetric")
								}),
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("th", {
									scope: "col",
									children: t("stats.colValue")
								}),
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("th", {
									scope: "col",
									children: t("stats.colNote")
								})
							] }) }),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("tbody", { children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(MetricRows, {
								t,
								view,
								groupSize
							}) })
						]
					})]
				}),
				/* @__PURE__ */ (0, react_jsx_runtime.jsx)("section", {
					className: WakatimeTab_module_css_default.section,
					children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: WakatimeTab_module_css_default.disclosure,
						children: [
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("button", {
								type: "button",
								className: WakatimeTab_module_css_default.disclosureRow,
								"aria-expanded": logsOpen,
								"aria-label": logsOpen ? t("logs.collapse") : t("logs.expand"),
								onClick: onToggleLogs,
								children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Chevron, { className: WakatimeTab_module_css_default.chevron }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
									className: WakatimeTab_module_css_default.disclosureTitle,
									children: t("logs.title")
								})]
							}),
							data.legacy === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
								type: "button",
								className: WakatimeTab_module_css_default.legacyRow,
								disabled: props.migrating,
								onClick: onMigrate,
								children: props.migrating ? t("logs.legacyMigrating") : t("logs.legacyHint")
							}),
							logsOpen ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
								className: WakatimeTab_module_css_default.disclosureBody,
								children: logs.length === 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
									className: WakatimeTab_module_css_default.muted,
									children: t("logs.empty")
								}) : /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("table", {
									className: `${WakatimeTab_module_css_default.table} ${WakatimeTab_module_css_default.logsTable}`,
									"data-bordered": bordered,
									"aria-label": t("logs.title"),
									children: [
										/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("colgroup", { children: [
											/* @__PURE__ */ (0, react_jsx_runtime.jsx)("col", {}),
											/* @__PURE__ */ (0, react_jsx_runtime.jsx)("col", {}),
											/* @__PURE__ */ (0, react_jsx_runtime.jsx)("col", {}),
											/* @__PURE__ */ (0, react_jsx_runtime.jsx)("col", {}),
											/* @__PURE__ */ (0, react_jsx_runtime.jsx)("col", {})
										] }),
										/* @__PURE__ */ (0, react_jsx_runtime.jsx)("thead", { children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("tr", { children: [
											/* @__PURE__ */ (0, react_jsx_runtime.jsx)("th", {
												scope: "col",
												children: t("logs.time")
											}),
											/* @__PURE__ */ (0, react_jsx_runtime.jsx)("th", {
												scope: "col",
												children: t("logs.records")
											}),
											/* @__PURE__ */ (0, react_jsx_runtime.jsx)("th", {
												scope: "col",
												children: t("logs.result")
											}),
											/* @__PURE__ */ (0, react_jsx_runtime.jsx)("th", {
												scope: "col",
												children: t("logs.detail")
											}),
											/* @__PURE__ */ (0, react_jsx_runtime.jsx)("th", {
												scope: "col",
												children: t("logs.action")
											})
										] }) }),
										/* @__PURE__ */ (0, react_jsx_runtime.jsx)("tbody", { children: logs.map((entry) => /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("tr", { children: [
											/* @__PURE__ */ (0, react_jsx_runtime.jsx)("td", { children: formatTime(entry.time) }),
											/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("td", { children: [
												groupDigits(entry.count, groupSize),
												" ",
												t("logs.count")
											] }),
											/* @__PURE__ */ (0, react_jsx_runtime.jsx)("td", {
												className: entry.ok ? WakatimeTab_module_css_default.ok : WakatimeTab_module_css_default.error,
												children: logStateText(entry)
											}),
											/* @__PURE__ */ (0, react_jsx_runtime.jsx)("td", {
												className: WakatimeTab_module_css_default.muted,
												"data-column": "detail",
												children: logDetail(entry)
											}),
											/* @__PURE__ */ (0, react_jsx_runtime.jsx)("td", {
												"data-column": "action",
												children: entry.state === "failed" && entry.taskId !== void 0 && entry.retryable !== false ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
													type: "button",
													className: compactButton,
													disabled: props.retryingId !== void 0,
													onClick: () => {
														onRetry(entry.taskId);
													},
													children: props.retryingId === entry.taskId ? t("logs.retrying") : t("logs.retry")
												}) : null
											})
										] }, entry.id)) })
									]
								})
							}) : null
						]
					})
				})
			] });
		}
		function MetricRows({ t, view, groupSize }) {
			const aggregate = view.aggregate;
			const avgOutputSpeed = averageOutputSpeed(aggregate.outputTokens, aggregate.thinkingMs);
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [
				/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("tr", { children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("td", {
						"data-column": "metric",
						children: t("stats.promptChars")
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("td", {
						"data-column": "value",
						children: groupDigits(aggregate.promptChars, groupSize)
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("td", {
						"data-column": "note",
						children: t("stats.promptEstimate").replace("{n}", groupDigits(aggregate.promptTokens, groupSize))
					})
				] }),
				/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("tr", { children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("td", {
						"data-column": "metric",
						children: t("stats.thinking")
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("td", {
						"data-column": "value",
						children: formatThinkingDuration(aggregate.thinkingMs)
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("td", {
						"data-column": "note",
						children: t("stats.noteThinking")
					})
				] }),
				/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("tr", { children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("td", {
						"data-column": "metric",
						children: t("stats.outputTokens")
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("td", {
						"data-column": "value",
						children: groupDigits(aggregate.outputTokens, groupSize)
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("td", {
						"data-column": "note",
						children: t("stats.noteOutput")
					})
				] }),
				/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("tr", { children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("td", {
						"data-column": "metric",
						children: t("stats.apiEffective")
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("td", {
						"data-column": "value",
						children: groupDigits(effectiveTokens(aggregate), groupSize)
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("td", {
						"data-column": "note",
						children: t("stats.noteApiEffective")
					})
				] }),
				/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("tr", { children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("td", {
						"data-column": "metric",
						children: t("stats.cacheHitTokens")
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("td", {
						"data-column": "value",
						children: groupDigits(aggregate.cacheReadTokens, groupSize)
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("td", {
						"data-column": "note",
						children: t("stats.noteCacheHitTokens")
					})
				] }),
				/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("tr", { children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("td", {
						"data-column": "metric",
						children: t("stats.avgOutputSpeed")
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("td", {
						"data-column": "value",
						children: t("stats.tokenPerSecond").replace("{n}", groupDigits(avgOutputSpeed, groupSize))
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("td", {
						"data-column": "note",
						children: t("stats.noteAvgOutputSpeed")
					})
				] })
			] });
		}
		function ToggleField({ label, checked, onChange, disabled }) {
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
				className: WakatimeTab_module_css_default.field,
				children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
					className: WakatimeTab_module_css_default.row,
					children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						className: WakatimeTab_module_css_default.fieldLabel,
						children: label
					}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
						type: "button",
						role: "switch",
						"aria-checked": checked,
						"aria-label": label,
						className: WakatimeTab_module_css_default.switch,
						disabled,
						onClick: () => {
							onChange(!checked);
						},
						children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { className: WakatimeTab_module_css_default.thumb })
					})]
				})
			});
		}
		function NumberField({ label, value, onChange, onCommit, disabled, max }) {
			const [raw, setRaw] = (0, react.useState)(String(value));
			const [editing, setEditing] = (0, react.useState)(false);
			const [focused, setFocused] = (0, react.useState)(false);
			(0, react.useEffect)(() => {
				if (editing && focused) return;
				setRaw(Number.isFinite(value) ? String(value) : "");
			}, [
				value,
				editing,
				focused
			]);
			const commit = (next) => {
				setEditing(false);
				const parsed = Number(next);
				if (next.trim() === "" || !Number.isInteger(parsed) || parsed < 1 || max !== void 0 && parsed > max) {
					setRaw(Number.isFinite(value) ? String(value) : "");
					return;
				}
				setRaw(String(parsed));
				onCommit(parsed);
			};
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
				className: WakatimeTab_module_css_default.field,
				children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
					className: WakatimeTab_module_css_default.row,
					children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						className: WakatimeTab_module_css_default.fieldLabel,
						children: label
					}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
						className: `${WakatimeTab_module_css_default.input} ${WakatimeTab_module_css_default.inputNarrow}`,
						type: "number",
						min: 1,
						max,
						"aria-label": label,
						disabled,
						value: raw,
						onChange: (event) => {
							const next = event.target.value;
							setEditing(true);
							setRaw(next);
							const parsed = Number(next);
							if (next === "" || !Number.isInteger(parsed) || parsed < 1 || max !== void 0 && parsed > max) return;
							onChange(parsed);
						},
						onFocus: () => {
							setEditing(true);
							setFocused(true);
						},
						onBlur: (event) => {
							setFocused(false);
							commit(event.target.value);
						},
						onKeyDown: (event) => {
							if (event.key === "Escape") {
								setEditing(false);
								setRaw(Number.isFinite(value) ? String(value) : "");
								return;
							}
							if (event.key !== "Enter") return;
							commit(event.currentTarget.value);
						}
					})]
				})
			});
		}
		function Chevron({ className }) {
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("svg", {
				className,
				width: 14,
				height: 14,
				viewBox: "0 0 16 16",
				fill: "none",
				"aria-hidden": "true",
				focusable: "false",
				children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", {
					d: "M4 6.5 8 10.5 12 6.5",
					stroke: "currentColor",
					strokeWidth: 1.5,
					strokeLinecap: "round",
					strokeLinejoin: "round"
				})
			});
		}
		function fromConfig(config) {
			return {
				enabled: config.enabled,
				reportInterval: config.reportInterval,
				reportEnabled: config.reportEnabled,
				includeTokens: config.includeTokens,
				includePrompts: config.includePrompts,
				debug: config.debug,
				tableBorders: config.tableBorders,
				digitGrouping: config.digitGrouping
			};
		}
		function SegmentedField({ label, value, options, onChange, disabled }) {
			const activeIndex = Math.max(0, options.findIndex((option) => option.value === value));
			const buttons = (0, react.useRef)([]);
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
				className: WakatimeTab_module_css_default.field,
				children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
					className: WakatimeTab_module_css_default.row,
					children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						className: WakatimeTab_module_css_default.fieldLabel,
						children: label
					}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: WakatimeTab_module_css_default.segmented,
						role: "radiogroup",
						"aria-label": label,
						style: {
							"--segment-count": options.length,
							"--segment-index": activeIndex
						},
						onKeyDown: (event) => {
							const step = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 0;
							if (step === 0) return;
							event.preventDefault();
							const nextIndex = (activeIndex + step + options.length) % options.length;
							const next = options[nextIndex];
							if (next === void 0) return;
							onChange(next.value);
							buttons.current[nextIndex]?.focus();
						},
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
							className: WakatimeTab_module_css_default.segmentKnob,
							"aria-hidden": "true"
						}), options.map((option) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
							type: "button",
							ref: (element) => {
								buttons.current[options.indexOf(option)] = element;
							},
							role: "radio",
							"aria-checked": option.value === value,
							tabIndex: option.value === value ? 0 : -1,
							className: WakatimeTab_module_css_default.segment,
							"data-active": option.value === value,
							disabled,
							onClick: () => {
								onChange(option.value);
							},
							children: option.label
						}, option.value))]
					})]
				})
			});
		}
		function formatTime(millis) {
			const date = new Date(millis);
			const pad = (value) => String(value).padStart(2, "0");
			const offset = -date.getTimezoneOffset();
			const sign = offset >= 0 ? "+" : "-";
			const abs = Math.abs(offset);
			return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
		}
		//#endregion
		//#region src/client/locales.ts
		const zh = {
			"tab.label": "WakaTime",
			"status.configured": "凭证就绪, 上报已启用",
			"status.notConfigured": "未配置 API Key, 上报暂停",
			"status.account": "当前账号",
			"status.loggedInAs": "已登录: {name}",
			"status.slotWrite": "写入槽",
			"status.slotRead": "读取槽",
			"status.slotMissing": "未配置",
			"status.sameAccountTitle": "两槽尚未确认是同一个账号",
			"status.sameAccountDetail": "写入槽与读取槽必须属于同一个 WakaTime 用户; 重新保存任一槽时会再次取证",
			"status.sameAccountEnvDetail": "由环境变量提供的槽位无法在界面里取证; 移除对应的环境变量并重启后重新保存该槽即可取证",
			"status.dataReadOnlyTitle": "本地数据只读",
			"status.dataReadOnlyDetail": "数据文件结构版本高于本插件或当前读不出, 本次运行不会写盘: 战绩与待发送队列在退出时丢失, 请检查数据目录或升级插件后重启",
			"status.readOnlyTitle": "配置文件为更高版本, 当前只读运行",
			"status.readOnlyDetail": "本插件支持的结构版本低于磁盘上的配置文件, 为避免破坏新版本数据, 已禁止写入凭证与设置; 请改用匹配该配置文件的插件版本, 或先手工备份该文件再替换成本插件可读的结构",
			"status.writeSlotMissingTitle": "读取槽已就绪, 还差写入槽的 API Key",
			"status.writeSlotMissingDetail": "心跳上报需要写入槽的 WakaTime API Key; 到 https://wakatime.com/settings/api-key 生成后填入写入槽即可恢复上报, 队列里的心跳不会丢",
			"status.sameAccountDifferentTitle": "两槽不属于同一个账号, 上报已暂停",
			"credential.title": "凭证",
			"credential.fromEnv": "由环境变量提供",
			"credential.save": "保存",
			"credential.placeholderApiKey": "粘贴 WakaTime API Key…",
			"credential.placeholderOauth": "粘贴 OAuth 访问令牌…",
			"credential.slotWrite": "写入槽: API Key(用于上报心跳)",
			"credential.slotRead": "读取槽: OAuth 令牌(用于账号与战绩)",
			"credential.hintSameAccount": "两槽必须属于同一个 WakaTime 用户, 保存时会自动取证",
			"credential.updatedAt": "更新时间",
			"credential.replaced": "已更换凭证",
			"credential.clear": "清除凭证",
			"credential.clearConfirm": "确认清除?",
			"credential.clearFailed": "清除凭证失败, 请稍后重试",
			"credential.cleared": "已清除凭证, 本地战绩保留",
			"credential.clearSkipped": "以下槽位由环境变量提供, 未能清除",
			"credential.added": "已保存凭证",
			"credential.partial": "写入槽尚未配置 API Key, 上报仍暂停",
			"credential.errEmpty": "凭证不能为空",
			"credential.errClientSecret": "这是 OAuth 应用密钥(client secret), 两槽都不能用",
			"credential.errApiKeyFormat": "API Key 形态不符: 应为 waka_ 加 36 位 UUID, 共 41 字符",
			"credential.errOauthFormat": "OAuth 令牌形态不符: 应以 waka_tok_ 开头, 且长度不小于 20 字符",
			"credential.errUnknownFormat": "无法识别的凭证格式",
			"credential.errWrongSlot": "凭证类型与槽位不符: 写入槽填 API Key, 读取槽填 OAuth 令牌",
			"credential.errInvalid": "凭证无效或验证失败",
			"credential.errEnvLocked": "该槽凭证由环境变量提供(WAKATIME_API_KEY 或 WAKATIME_OAUTH_TOKEN), 其优先级高于本地保存; 请先移除对应环境变量再重启 dsh",
			"credential.errReadScope": "该 OAuth 令牌被服务端拒绝, 无法读取账号与战绩; 请确认复制的是完整令牌",
			"credential.errWriteScope": "该 API Key 被服务端拒绝, 无法写入心跳; 请确认复制的是完整密钥",
			"credential.errNetwork": "验证凭证时网络异常, 请检查网络后重试",
			"credential.errDifferentAccount": "两槽不属于同一个 WakaTime 用户, 已拒绝保存; 若要换账号, 请先清除两槽凭证再依次填入",
			"credential.errConfigReadonly": "配置文件结构版本高于本插件, 当前只读运行, 无法保存凭证",
			"credential.errPersistFailed": "凭证写入磁盘失败, 请检查配置目录权限后重试",
			"credential.saveFailed": "保存凭证失败",
			"stats.title": "Agent 协作战绩",
			"stats.promptChars": "提示词字符总量",
			"stats.promptEstimate": "≈ {n} token",
			"stats.tokenPerSecond": "{n} token/s",
			"stats.thinking": "模型思考总时长",
			"stats.outputTokens": "输出 TOKEN 总量",
			"stats.apiEffective": "有效 TOKEN 消耗量",
			"stats.avgOutputSpeed": "平均输出速度",
			"stats.colMetric": "指标名称",
			"stats.colValue": "指标数值",
			"stats.colNote": "备注",
			"stats.noteThinking": "步骤开始至首 TOKEN 输出",
			"stats.noteOutput": "官方 ai_output_tokens",
			"stats.noteApiEffective": "未命中输入 + 缓存读写 + 输出",
			"stats.noteAvgOutputSpeed": "TOKEN 输出速度",
			"stats.cacheHitTokens": "缓存命中 TOKEN 总量",
			"stats.noteCacheHitTokens": "输入侧命中提示词缓存的 TOKEN",
			"cloud.sync": "同步",
			"cloud.syncing": "同步中…",
			"cloud.syncedAt": "同步时间",
			"cloud.never": "尚未同步",
			"cloud.failed": "同步失败",
			"cloud.errNoCredential": "同步失败: 读取槽未配置 OAuth 令牌",
			"cloud.errFailed": "同步失败: 网络或服务端异常",
			"cloud.errRejected": "同步失败: 读取槽凭证被服务端拒绝",
			"cloud.range": "近 7 天",
			"logs.title": "上报记录",
			"logs.expand": "展开上报记录",
			"logs.collapse": "收起上报记录",
			"logs.empty": "暂无上报记录",
			"logs.count": "条",
			"logs.time": "时间",
			"logs.records": "条数",
			"logs.result": "结果",
			"logs.detail": "详情",
			"logs.success": "成功",
			"logs.failed": "失败",
			"logs.retried": "已重试",
			"logs.retry": "重试",
			"logs.retrying": "重试中…",
			"logs.attempts": "已尝试 {n} 次",
			"logs.errCredential": "凭证失效或权限不足",
			"logs.errNetwork": "网络或服务端异常",
			"logs.errPayload": "上报被服务端拒绝(载荷或端点不被接受)",
			"logs.errRateLimit": "被 WakaTime 限流, 该批已回到队列等待自动重试",
			"logs.errUnknown": "其它错误",
			"status.rejectedShort": "上报被拒",
			"status.rejectedTitle": "心跳上报被服务端拒绝",
			"status.rejectedDetail": "原因: {reason}",
			"status.queuedDetail": "当前积压 {n} 条, 修好凭证后会自动续传",
			"logs.retryUnavailable": "该失败任务已不在待重试列表, 可能在其它进程或已被重试",
			"logs.retryBusy": "已放回队列, 但本轮推送正忙, 稍后会自动重试",
			"logs.retryFailed": "重试失败",
			"logs.legacyHint": "存在旧版数据, 点击迁移",
			"logs.legacyMigrating": "迁移中…",
			"logs.legacyDone": "旧版数据已迁移",
			"logs.legacyFailed": "迁移失败, 请稍后重试",
			"logs.action": "操作",
			"config.title": "配置",
			"config.open": "配置",
			"config.collapse": "收起配置",
			"config.enabled": "启用上报(关闭后新心跳直接丢弃)",
			"config.reportInterval": "上报间隔(秒)",
			"config.reportEnabled": "开启定时上报",
			"config.includeTokens": "上报 TOKEN 用量",
			"config.includePrompts": "上报提示词长度",
			"config.debug": "调试日志",
			"config.tableBorders": "显示表格边框",
			"config.digitGrouping": "数位分隔符",
			"config.digitGroupingThousand": "千位",
			"config.digitGroupingMyriad": "万位",
			"config.saving": "保存中…",
			"config.instantHint": "修改立即生效",
			"config.groupReporting": "上报",
			"config.groupPayload": "上报字段",
			"config.groupDisplay": "展示",
			"config.groupDiagnostics": "诊断",
			"config.saveFailed": "保存失败",
			"config.errReadonly": "配置只读: 配置文件结构版本高于本插件支持版本, 暂不可修改",
			"config.invalidValue": "取值不合法",
			"action.refresh": "刷新",
			"state.loading": "加载中…",
			"state.loadFailed": "加载失败(Web 接口仅在 web profile 提供)"
		};
		const en = {
			"tab.label": "WakaTime",
			"status.configured": "Credential ready, reporting enabled",
			"status.notConfigured": "API Key missing, reporting paused",
			"status.account": "Current account",
			"status.loggedInAs": "Logged in as {name}",
			"status.slotWrite": "Write slot",
			"status.slotRead": "Read slot",
			"status.slotMissing": "Not configured",
			"status.sameAccountTitle": "The two slots are not confirmed as the same account",
			"status.sameAccountDetail": "The write slot and the read slot must belong to the same WakaTime user; saving either slot verifies it again",
			"status.sameAccountEnvDetail": "A slot supplied by an environment variable cannot be verified in the UI; remove that variable, restart dsh and save the slot again to verify",
			"status.dataReadOnlyTitle": "Local data is read-only",
			"status.dataReadOnlyDetail": "The data file uses a newer structure than this plugin supports, or cannot be read right now, so this run never writes to disk: stats and the pending queue are lost on exit. Check the data directory or upgrade the plugin, then restart",
			"status.readOnlyTitle": "The config file is from a newer version, running read-only",
			"status.readOnlyDetail": "The config file on disk uses a newer structure than this plugin supports. Writes to credentials and settings are disabled to protect it; use a plugin version that matches this config file, or back up the file manually before replacing it with a structure this plugin can read",
			"status.writeSlotMissingTitle": "The read slot is ready, the write slot API key is still missing",
			"status.writeSlotMissingDetail": "Heartbeat reporting needs a WakaTime API key in the write slot; create one at https://wakatime.com/settings/api-key and paste it there to resume. Queued heartbeats are kept",
			"status.sameAccountDifferentTitle": "The two slots belong to different accounts, reporting is paused",
			"credential.title": "Credentials",
			"credential.fromEnv": "Provided by environment",
			"credential.save": "Save",
			"credential.placeholderApiKey": "Paste your WakaTime API key…",
			"credential.placeholderOauth": "Paste your OAuth access token…",
			"credential.slotWrite": "Write slot: API key (used to report heartbeats)",
			"credential.slotRead": "Read slot: OAuth token (used for account and stats)",
			"credential.hintSameAccount": "Both slots must belong to the same WakaTime user; saving verifies it automatically",
			"credential.updatedAt": "Updated at",
			"credential.replaced": "Credential replaced",
			"credential.clear": "Clear credentials",
			"credential.clearConfirm": "Confirm clear?",
			"credential.clearFailed": "Failed to clear the credentials, please retry",
			"credential.cleared": "Credentials cleared; local stats are kept",
			"credential.clearSkipped": "These slots are supplied by environment variables and were not cleared",
			"credential.added": "Credential saved",
			"credential.partial": "The API Key slot is still empty, reporting stays paused",
			"credential.errEmpty": "The credential must not be empty",
			"credential.errClientSecret": "This is an OAuth client secret and cannot be used in either slot",
			"credential.errApiKeyFormat": "Malformed API key: expected waka_ plus a 36 character UUID, 41 characters in total",
			"credential.errOauthFormat": "Malformed OAuth token: it must start with waka_tok_ and be at least 20 characters long",
			"credential.errUnknownFormat": "Unrecognized credential format",
			"credential.errWrongSlot": "Wrong credential type for this slot: API key for the write slot, OAuth token for the read slot",
			"credential.errInvalid": "Credential invalid or verification failed",
			"credential.errEnvLocked": "This slot is supplied by an environment variable (WAKATIME_API_KEY or WAKATIME_OAUTH_TOKEN) and takes precedence over the saved credential; remove that variable and restart dsh",
			"credential.errReadScope": "The OAuth token was rejected and cannot read the account or stats; make sure the whole token was copied",
			"credential.errWriteScope": "The API key was rejected and cannot write heartbeats; make sure the whole key was copied",
			"credential.errNetwork": "Network error while verifying the credential, please retry",
			"credential.errDifferentAccount": "The two slots belong to different WakaTime users, so the save was rejected; to switch accounts, clear both slots first and then fill them in one by one",
			"credential.errConfigReadonly": "The config file uses a newer structure than this plugin supports, running read-only: the credential cannot be saved",
			"credential.errPersistFailed": "Failed to write the credential to disk, please check the config directory permissions and retry",
			"credential.saveFailed": "Failed to save the credential",
			"stats.title": "Agent collaboration battle stats",
			"stats.promptChars": "Prompt characters",
			"stats.promptEstimate": "≈ {n} token(s)",
			"stats.tokenPerSecond": "{n} token/s",
			"stats.thinking": "Model thinking time",
			"stats.outputTokens": "Output TOKEN total",
			"stats.apiEffective": "Effective TOKEN usage",
			"stats.avgOutputSpeed": "Average output speed",
			"stats.colMetric": "Metric name",
			"stats.colValue": "Metric value",
			"stats.colNote": "Note",
			"stats.noteThinking": "Step start to first TOKEN output",
			"stats.noteOutput": "Official ai_output_tokens",
			"stats.noteApiEffective": "Uncached input + cache read/write + output",
			"stats.noteAvgOutputSpeed": "TOKEN output speed",
			"stats.cacheHitTokens": "Cache hit TOKEN total",
			"stats.noteCacheHitTokens": "Input TOKEN served from the prompt cache",
			"cloud.sync": "Sync",
			"cloud.syncing": "Syncing…",
			"cloud.syncedAt": "Synced at",
			"cloud.never": "Not synced yet",
			"cloud.failed": "Sync failed",
			"cloud.errNoCredential": "Sync failed: the read slot has no OAuth token",
			"cloud.errFailed": "Sync failed: network or upstream error",
			"cloud.errRejected": "Sync failed: the read slot credential was rejected",
			"cloud.range": "Last 7 days",
			"logs.title": "Report log",
			"logs.expand": "Expand report log",
			"logs.collapse": "Collapse report log",
			"logs.empty": "No report records yet",
			"logs.count": "items",
			"logs.time": "Time",
			"logs.records": "Count",
			"logs.result": "Result",
			"logs.detail": "Detail",
			"logs.success": "Success",
			"logs.failed": "Failed",
			"logs.retried": "Retried",
			"logs.retry": "Retry",
			"logs.retrying": "Retrying…",
			"logs.attempts": "attempts: {n}",
			"logs.errCredential": "Credential rejected or lacking permission",
			"logs.errNetwork": "Network or upstream error",
			"logs.errPayload": "Rejected by the server (payload or endpoint not accepted)",
			"logs.errRateLimit": "Rate limited by WakaTime; this batch went back to the queue for an automatic retry",
			"logs.errUnknown": "Other error",
			"status.rejectedShort": "Push rejected",
			"status.rejectedTitle": "Heartbeat pushes are rejected by the server",
			"status.rejectedDetail": "Reason: {reason}",
			"status.queuedDetail": "{n} heartbeats are queued and will be pushed once the credential is fixed",
			"logs.retryUnavailable": "That failed task is no longer pending, it may belong to another process or was already retried",
			"logs.retryBusy": "Queued again, but the current push round is busy; it will be retried automatically",
			"logs.retryFailed": "Retry failed",
			"logs.legacyHint": "Legacy data found, click to migrate",
			"logs.legacyMigrating": "Migrating…",
			"logs.legacyDone": "Legacy data migrated",
			"logs.legacyFailed": "Migration failed, please retry later",
			"logs.action": "Action",
			"config.title": "Configuration",
			"config.open": "Configuration",
			"config.collapse": "Hide configuration",
			"config.enabled": "Enable reporting (new heartbeats are dropped when off)",
			"config.reportInterval": "Report interval (seconds)",
			"config.reportEnabled": "Enable scheduled reporting",
			"config.includeTokens": "Report token usage",
			"config.includePrompts": "Report prompt length",
			"config.debug": "Debug logging",
			"config.tableBorders": "Show table borders",
			"config.digitGrouping": "Digit grouping",
			"config.digitGroupingThousand": "Thousands",
			"config.digitGroupingMyriad": "Ten thousands",
			"config.saving": "Saving…",
			"config.instantHint": "Changes apply immediately",
			"config.groupReporting": "Reporting",
			"config.groupPayload": "Payload",
			"config.groupDisplay": "Display",
			"config.groupDiagnostics": "Diagnostics",
			"config.saveFailed": "Save failed",
			"config.errReadonly": "Config is read-only: the config file structure is newer than this plugin supports",
			"config.invalidValue": "Invalid value",
			"action.refresh": "Refresh",
			"state.loading": "Loading…",
			"state.loadFailed": "Load failed (Web API is only available in the web profile)"
		};
		//#endregion
		//#region src/client/index.ts
		/** 字典命名空间 */
		const NS = "wakatime";
		/** 必需服务:slot 注册表与 locale 服务 */
		const inject = ["slots", "locale"];
		/**
		* 浏览器端插件主体:注册字典并等待 conversation.view 声明后注册标签页。
		* @param ctx - 浏览器插件上下文(cordis Context,slots/locale 经声明合并)。
		*/
		function apply(ctx) {
			ctx.effect(() => ctx.locale.register(NS, {
				zh,
				en
			}), "wakatime: dictionaries");
			const t = ctx.locale.bind(NS);
			ctx.slots.inject("conversation.view", () => ctx.slots.register({
				name: "conversation.view",
				id: "wakatime",
				order: 20,
				locale: NS,
				label: () => t("tab.label")
			}, WakatimeTab));
		}
		//#endregion
		exports.WakatimeTab = WakatimeTab;
		exports.apply = apply;
		exports.inject = inject;
		return module.exports;
	}
});
