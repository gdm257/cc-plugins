import { createRequire } from "node:module";
import { homedir, hostname, platform, release } from "node:os";
import { assistantStreamFirstTokenTime, lastAssistantStreamChunk } from "@deepseek-ai/dsh-llm/assistant-stream";
import { deriveEventMessage } from "@deepseek-ai/dsh-session";
import Schema from "@deepseek-ai/schemastery";
import { access, chmod, mkdir, open, readFile, readdir, rename, stat, unlink, writeFile } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { defineTool } from "@deepseek-ai/dsh-tools";
//#region src/constants.ts
const DEFAULT_LANGUAGE = "zh-CN";
const FALLBACK_LANGUAGE = "zh-CN";
const SUPPORTED_LANGUAGES = ["zh-CN", "en-US"];
const CONFIG_FILE_NAME = "config.json";
const BUCKET_FILE_NAME = "buckets.json";
const BUCKET_SAVE_DEBOUNCE_MS = 2e3;
const PERSIST_RETRY_BASE_MS = 5e3;
const PERSIST_RETRY_MAX_MS = 6e4;
const BUCKET_LOCK_FILE_NAME = "buckets.lock";
const CONFIG_LOCK_FILE_NAME = "config.lock";
const STORAGE_LOCK_TTL_MS = 1e4;
const STORAGE_LOCK_RENEW_MS = 2e3;
const PENDING_QUEUE_LIMIT = 5e3;
const PUSH_FAILURE_BREAKER_COOLDOWN_MS = 3e5;
const LEGACY_STATS_FILE_NAME = "stats.json";
const LEGACY_HEARTBEAT_FILE_NAME = "heartbeats.json";
const GIT_DIR_NAME = ".git";
const WAKATIME_API_BASE = "https://wakatime.com/api/v1";
const HEARTBEATS_PATH = "/users/current/heartbeats";
const HEARTBEATS_BULK_PATH = "/users/current/heartbeats.bulk";
const USER_INFO_PATH = "/users/current";
const SUMMARIES_PATH = "/users/current/summaries";
const ANONYMOUS_DISPLAY_NAME = "Anonymous User";
const API_KEY_PATTERN = /^waka_[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
const SAME_ACCOUNT_PROBE_ENTITY_PREFIX = "dsh-wakatime-slot-probe";
const SAME_ACCOUNT_CONFIRM_DELAY_MS = 1500;
const SAME_ACCOUNT_CLEANUP_BUDGET_MS = 45e3;
const SAME_ACCOUNT_TOTAL_BUDGET_MS = 2e4;
const SAME_ACCOUNT_DATE_OFFSETS = [
	0,
	-1,
	1,
	-2,
	2
];
const CLOUD_SUMMARY_RANGE = "last_7_days";
const REPORT_INTERVAL_MAX_SECONDS = 3600;
const RETRY_BASE_DELAY_MS = 1e3;
const RETRY_MAX_DELAY_MS = 3e4;
const REQUEST_TIMEOUT_MS = 3e4;
const USER_PROFILE_STATUS_TIMEOUT_MS = 3e3;
const OFFLINE_FLUSH_INTERVAL_MS = 3e4;
const HEARTBEAT_CATEGORY_AI = "ai coding";
const HEARTBEAT_CATEGORY_TOOL = "debugging";
const AI_SESSION_GLOBAL_ID = "dsh_waka_time_plugin";
const PROMPT_TOKEN_ESTIMATE_DIVISOR = 1.5;
const WEB_STATUS_PATH = "/api/wakatime/status";
const WEB_CONFIG_PATH = "/api/wakatime/config";
const WEB_CREDENTIAL_PATH = "/api/wakatime/credential";
const WEB_LOGS_PATH = "/api/wakatime/logs";
const WEB_SYNC_PATH = "/api/wakatime/sync";
const WEB_CREDENTIAL_CLEAR_PATH = "/api/wakatime/credential/clear";
const WEB_RETRY_PATH = "/api/wakatime/retry";
const WEB_MIGRATE_PATH = "/api/wakatime/migrate";
const ENV_OAUTH_TOKEN = "WAKATIME_OAUTH_TOKEN";
const ENV_API_KEY = "WAKATIME_API_KEY";
const ENV_DSH_HOME = "DSH_HOME";
const IDLE_WAIT_TIMEOUT_MS = 5e3;
const SYNC_FORCE_HEADER = "x-dsh-wakatime-force";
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
function maskCredential(secret) {
	const value = secret.trim();
	if (value.length <= 16) return "*".repeat(value.length);
	const head = value.slice(0, 8);
	const tail = value.slice(-8);
	return head + "*".repeat(8) + tail;
}
//#endregion
//#region src/errors.ts
var NotAuthenticatedError = class extends Error {
	constructor() {
		super("WakaTime credential not configured");
		this.name = "NotAuthenticatedError";
	}
};
var CredentialInputError = class extends Error {
	code;
	constructor(code) {
		super(code);
		this.name = "CredentialInputError";
		this.code = code;
	}
};
var ConfigReadOnlyError = class extends Error {
	constructor(reason = "config file is running read-only") {
		super(reason);
		this.name = "ConfigReadOnlyError";
	}
};
//#endregion
//#region src/http/types.ts
var WakaTimeError = class extends Error {
	status;
	code;
	constructor(status, message, code) {
		super(message);
		this.name = "WakaTimeError";
		this.status = status;
		this.code = code;
	}
};
//#endregion
//#region src/useragent.ts
const PLUGIN_NAME = "dsh-wakatime-plugin";
const EDITOR_NAME = "dsh";
function osName() {
	const name = platform();
	if (name === "win32") return "Windows";
	if (name === "darwin") return "macOS";
	if (name === "linux") return "Linux";
	return name;
}
function readVersion(specifier) {
	try {
		const manifest = createRequire(import.meta.url)(specifier);
		return typeof manifest.version === "string" ? manifest.version : void 0;
	} catch {
		return;
	}
}
function machineName() {
	try {
		return hostname() || "unknown";
	} catch {
		return "unknown";
	}
}
function editorToken() {
	const hostVersion = readVersion("@deepseek-ai/dsh/package.json") ?? readVersion("@deepseek-ai/dsh-session/package.json");
	return hostVersion === void 0 ? EDITOR_NAME : `${EDITOR_NAME}/${hostVersion}`;
}
let cached;
function userAgent() {
	if (cached !== void 0) return cached;
	const pluginVersion = readVersion("../package.json") ?? "unknown";
	cached = `${PLUGIN_NAME}/${pluginVersion} (${osName()}-${release()}) ${editorToken()}`;
	return cached;
}
//#endregion
//#region src/http/index.ts
function isRetryableStatus(status) {
	return status === 429 || status >= 500;
}
function sleep$2(ms) {
	return new Promise((resolve) => {
		setTimeout(resolve, ms).unref?.();
	});
}
function signalOf(caller) {
	const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
	return caller === void 0 ? timeout : AbortSignal.any([timeout, caller]);
}
var FetchHttpClient = class {
	async request(path, options = {}) {
		const url = path.startsWith("http") ? path : `${WAKATIME_API_BASE}${path}`;
		const method = options.method ?? "GET";
		const headers = { "User-Agent": userAgent() };
		if (options.auth) headers.Authorization = options.auth.scheme + " " + options.auth.value;
		if (options.body !== void 0) headers["Content-Type"] = "application/json";
		const init = {
			method,
			headers,
			redirect: "manual"
		};
		if (options.body !== void 0) init.body = JSON.stringify(options.body);
		const maxRetries = options.noRetry ? 0 : options.maxRetries ?? 5;
		let attempt = 0;
		for (;;) {
			attempt++;
			let response;
			try {
				response = await fetch(url, {
					...init,
					signal: signalOf(options.signal)
				});
			} catch (error) {
				if (options.signal?.aborted) throw new WakaTimeError(0, "request aborted");
				if (attempt > maxRetries) throw new WakaTimeError(0, `Network request failed: ${error.message}`);
				await this.backoff(attempt);
				continue;
			}
			if (response.status >= 200 && response.status < 300) {
				const text = await response.text();
				if (!text) return void 0;
				try {
					return JSON.parse(text);
				} catch {
					throw new WakaTimeError(response.status, "WakaTime API returned a non-JSON response");
				}
			}
			const last = attempt > maxRetries;
			if (isRetryableStatus(response.status) && !last) {
				await this.backoff(attempt);
				continue;
			}
			if (response.status >= 300 && response.status < 400) {
				if (attempt > maxRetries) throw new WakaTimeError(429, "WakaTime API redirected (rate limit hint)");
				await this.backoff(attempt);
				continue;
			}
			let message = `WakaTime API responded with status ${response.status}`;
			let code;
			try {
				const text = await response.text();
				const parsed = text ? JSON.parse(text) : void 0;
				if (parsed && typeof parsed === "object") {
					const body = parsed;
					const list = Array.isArray(body.errors) ? body.errors.filter((item) => typeof item === "string") : [];
					const fromError = typeof body.error === "string" ? body.error : "";
					const fromMessage = typeof body.message === "string" ? body.message : "";
					code = fromError === "" ? void 0 : fromError;
					message = fromMessage || fromError || list.join("; ") || message;
				}
			} catch {}
			throw new WakaTimeError(response.status, message, code);
		}
	}
	async backoff(attempt) {
		await sleep$2(Math.min(RETRY_BASE_DELAY_MS * 2 ** (attempt - 1), RETRY_MAX_DELAY_MS));
	}
};
//#endregion
//#region src/auth/credential.ts
var ApiKeyCredential = class {
	secret;
	type = "api_key";
	constructor(secret) {
		this.secret = secret;
	}
	get maskedSecret() {
		return maskCredential(this.secret);
	}
	authHeader() {
		return {
			scheme: "Basic",
			value: Buffer.from(this.secret, "utf8").toString("base64")
		};
	}
};
var OauthCredential = class {
	secret;
	type = "oauth";
	constructor(secret) {
		this.secret = secret;
	}
	get maskedSecret() {
		return maskCredential(this.secret);
	}
	authHeader() {
		return {
			scheme: "Bearer",
			value: this.secret
		};
	}
};
//#endregion
//#region src/auth/same-account.ts
function localDate(timestamp) {
	const date = new Date(timestamp);
	const pad = (value) => String(value).padStart(2, "0");
	return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
function shiftedDate(timestamp, offsetDays) {
	const date = new Date(timestamp);
	date.setDate(date.getDate() + offsetDays);
	return localDate(date.getTime());
}
function candidateDates(timestamp) {
	return [...new Set(SAME_ACCOUNT_DATE_OFFSETS.map((offset) => shiftedDate(timestamp, offset)))];
}
function sleep$1(ms) {
	return new Promise((resolve) => {
		setTimeout(resolve, ms).unref?.();
	});
}
function probeMarker() {
	const stamp = Date.now().toString(36);
	const random = Math.random().toString(36).slice(2, 8);
	return `${SAME_ACCOUNT_PROBE_ENTITY_PREFIX}-${stamp}-${random}`;
}
function isStaleProbe(item) {
	if (typeof item.entity !== "string") return false;
	if (!(/* @__PURE__ */ new RegExp("^dsh-wakatime-slot-probe-[a-z0-9]+-[a-z0-9]+$")).test(item.entity)) return false;
	if (item.type !== void 0 && item.type !== "app") return false;
	if (item.is_write === true) return false;
	return true;
}
async function deleteProbes(http, header, date, ids, signal, logger) {
	if (ids.length === 0) return;
	try {
		await http.request(HEARTBEATS_BULK_PATH, {
			method: "DELETE",
			body: {
				date,
				ids: [...ids]
			},
			auth: header,
			noRetry: true,
			signal
		});
	} catch (error) {
		logger?.warn?.("[wakatime] failed to delete same-account probe heartbeat: " + String(error));
	}
}
async function probeSameAccount(http, writeHeader, readHeader, logger, budgetMs = SAME_ACCOUNT_TOTAL_BUDGET_MS) {
	const marker = probeMarker();
	const now = Date.now();
	const budget = new AbortController();
	const budgetTimer = setTimeout(() => {
		budget.abort();
	}, budgetMs);
	budgetTimer.unref?.();
	let createdId = "";
	const pending = /* @__PURE__ */ new Map();
	const remember = (date, id) => {
		const bucket = pending.get(date) ?? /* @__PURE__ */ new Set();
		bucket.add(id);
		pending.set(date, bucket);
	};
	let lastMissSize = 0;
	const sweep = async (dates) => {
		let hit = false;
		for (const date of dates) {
			let list;
			try {
				list = await http.request(`${HEARTBEATS_PATH}?date=${date}`, {
					method: "GET",
					auth: readHeader,
					noRetry: true,
					signal: budget.signal
				});
			} catch (error) {
				if (hit) {
					logger?.warn?.("[wakatime] failed to sweep probe residue: " + String(error));
					continue;
				}
				throw error;
			}
			if (!Array.isArray(list?.data)) {
				if (hit) continue;
				return { kind: "unknown" };
			}
			for (const item of list.data) {
				if (item === null || typeof item !== "object") continue;
				const id = typeof item.id === "string" ? item.id : "";
				if (item.entity === marker || id !== "" && id === createdId) {
					hit = true;
					remember(date, id === "" ? createdId : id);
					continue;
				}
				if (id !== "" && isStaleProbe(item)) remember(date, id);
			}
			if (list.data.length === 0) continue;
			if (list.data.length >= 100) {
				if (hit) continue;
				return { kind: "unknown" };
			}
			lastMissSize = list.data.length;
		}
		return {
			kind: "ok",
			hit,
			size: lastMissSize
		};
	};
	try {
		const created = await http.request(HEARTBEATS_PATH, {
			method: "POST",
			body: {
				entity: marker,
				type: "app",
				category: "debugging",
				time: Math.floor(now / 1e3),
				is_write: false
			},
			auth: writeHeader,
			noRetry: true,
			signal: budget.signal
		});
		createdId = typeof created?.data?.id === "string" ? created.data.id : "";
		if (createdId === "") {
			logger?.warn?.("[wakatime] probe heartbeat write returned no id, verdict unknown");
			try {
				await sweep(candidateDates(Date.now()));
			} catch {}
			return "unknown";
		}
		const dates = candidateDates(Date.now());
		for (let attempt = 0; attempt <= 3; attempt += 1) {
			if (attempt > 0) await sleep$1(800);
			const result = await sweep(dates);
			if (result.kind === "unknown") return "unknown";
			if (result.hit) return "same";
		}
		if (!budget.signal.aborted) {
			await sleep$1(SAME_ACCOUNT_CONFIRM_DELAY_MS);
			if (!budget.signal.aborted) {
				const confirm = await sweep(dates);
				if (confirm.kind === "unknown") return "unknown";
				if (confirm.hit) return "same";
			}
		}
		if (budget.signal.aborted) return "unknown";
		return lastMissSize > 0 ? "different" : "unknown";
	} catch (error) {
		logger?.warn?.("[wakatime] same-account probe failed: " + String(error));
		return "unknown";
	} finally {
		clearTimeout(budgetTimer);
		if (createdId !== "") {
			if (![...pending.entries()].some(([, ids]) => ids.has(createdId))) for (const date of candidateDates(Date.now())) remember(date, createdId);
		}
		const cleanup = new AbortController();
		const cleanupTimer = setTimeout(() => {
			cleanup.abort();
		}, SAME_ACCOUNT_CLEANUP_BUDGET_MS);
		cleanupTimer.unref?.();
		try {
			for (const [date, ids] of pending) await deleteProbes(http, writeHeader, date, [...ids], cleanup.signal, logger);
		} finally {
			clearTimeout(cleanupTimer);
		}
	}
}
//#endregion
//#region src/auth/index.ts
function isAnonymousPlaceholder(value) {
	return value.toLowerCase() === ANONYMOUS_DISPLAY_NAME.toLowerCase();
}
function pickUsername(user) {
	const candidates = [
		user.username,
		user.full_name,
		user.display_name,
		user.email,
		user.id
	];
	for (const candidate of candidates) {
		const value = typeof candidate === "string" ? candidate.trim() : "";
		if (!value || isAnonymousPlaceholder(value)) continue;
		return value;
	}
}
function withTimeout(task, ms) {
	const controller = new AbortController();
	const timer = setTimeout(() => {
		controller.abort();
	}, ms);
	timer.unref?.();
	return task(controller.signal).finally(() => {
		clearTimeout(timer);
	});
}
function emptyConfig() {
	return {
		version: 4,
		settings: {}
	};
}
function rejectCode(reason) {
	return reason === "unknown" ? "unknown_format" : reason;
}
var AuthManagerImpl = class {
	http;
	configManager;
	stored = null;
	profileFailureAt = 0;
	envWarned = /* @__PURE__ */ new Set();
	loaded = false;
	listeners = /* @__PURE__ */ new Set();
	writes = Promise.resolve();
	logger;
	constructor(http, configManager, logger) {
		this.http = http;
		this.configManager = configManager;
		this.logger = logger;
	}
	onChange(listener) {
		this.listeners.add(listener);
		return () => {
			this.listeners.delete(listener);
		};
	}
	async getWriteSecret() {
		return this.slotSecret("write");
	}
	async getReadSecret() {
		return this.slotSecret("read");
	}
	async getWriteAuthHeader() {
		const secret = await this.slotSecret("write");
		if (secret === null) throw new NotAuthenticatedError();
		if (!(this.envSecret("write") !== null || this.envSecret("read") !== null) && this.sameAccountOf(this.stored) === "different") throw new NotAuthenticatedError();
		return new ApiKeyCredential(secret).authHeader();
	}
	async getReadAuthHeader() {
		const secret = await this.slotSecret("read");
		if (secret === null) throw new NotAuthenticatedError();
		if (!(this.envSecret("write") !== null || this.envSecret("read") !== null) && this.sameAccountOf(this.stored) === "different") throw new NotAuthenticatedError();
		return new OauthCredential(secret).authHeader();
	}
	setCredential(slot, input) {
		return this.queueWrite(() => this.applyCredential(slot, input));
	}
	queueWrite(task) {
		const run = this.writes.then(task, task);
		this.writes = run.catch(() => {});
		return run;
	}
	async applyCredential(slot, input) {
		if (this.envSecret(slot) !== null) throw new CredentialInputError("env_locked");
		if (this.configManager.isReadOnly()) {
			await this.configManager.refresh();
			if (this.configManager.isReadOnly()) throw new ConfigReadOnlyError();
		}
		const detection = detectSlotCredential(input, slot);
		if (!detection.ok) throw new CredentialInputError(rejectCode(detection.reason));
		const secret = input.trim();
		const stored = await this.config() ?? emptyConfig();
		let profile = {};
		let writeScope;
		if (slot === "write") {
			writeScope = await this.probeWriteScope(secret);
			if (writeScope === "missing") throw new CredentialInputError("write_scope");
			if (writeScope !== "ok") throw new CredentialInputError("network");
		} else try {
			profile = await this.validateReadSecret(secret);
		} catch (error) {
			if (error instanceof WakaTimeError && (error.status === 401 || error.status === 403)) throw new CredentialInputError("read_scope");
			if (error instanceof WakaTimeError && (error.status === 0 || error.status >= 500)) throw new CredentialInputError("network");
			throw error;
		}
		const writeSecret = slot === "write" ? secret : await this.slotSecret("write");
		const readSecret = slot === "read" ? secret : await this.slotSecret("read");
		const verdict = await this.checkSameAccount(writeSecret, readSecret);
		if (verdict === "different") {
			this.logger?.warn?.("[wakatime] rejected credential: the two slots belong to different accounts");
			throw new CredentialInputError("different_account");
		}
		const stamp = Date.now();
		const previous = this.storedSlot(stored, slot);
		const existed = previous?.secret === secret;
		const replaced = previous !== void 0 && !existed;
		const record = {
			secret,
			type: slot === "write" ? "api_key" : "oauth",
			updatedAt: stamp
		};
		const { userId: _oldUserId, username: _oldUsername, accountUpdatedAt: _oldAccountAt, ...rest } = stored;
		const writeUpdatedAt = slot === "write" ? stamp : stored.writeCredentialUpdatedAt ?? 0;
		const readUpdatedAt = slot === "read" ? stamp : stored.readCredentialUpdatedAt ?? 0;
		const next = {
			...rest,
			version: 4,
			...slot === "write" ? {
				writeCredential: record,
				writeCredentialUpdatedAt: stamp,
				writeScope
			} : {
				readCredential: record,
				readCredentialUpdatedAt: stamp
			},
			...slot === "read" ? {
				...profile.userId === void 0 ? {} : { userId: profile.userId },
				...profile.username === void 0 ? {} : { username: profile.username },
				accountUpdatedAt: stamp
			} : {
				...stored.userId === void 0 ? {} : { userId: stored.userId },
				...stored.username === void 0 ? {} : { username: stored.username },
				...stored.accountUpdatedAt === void 0 ? {} : { accountUpdatedAt: stored.accountUpdatedAt }
			},
			sameAccount: {
				verdict,
				writeUpdatedAt,
				readUpdatedAt,
				checkedAt: stamp
			}
		};
		await this.setStored(next);
		return {
			slot,
			maskedSecret: maskCredential(secret),
			...profile.username === void 0 ? {} : { username: profile.username },
			existed,
			replaced,
			updatedAt: stamp,
			...writeScope === void 0 ? {} : { writeScope },
			sameAccount: verdict,
			paired: await this.slotSecret("write") !== null
		};
	}
	async probeWriteScope(secret) {
		try {
			await this.http.request(HEARTBEATS_PATH, {
				method: "POST",
				body: {},
				auth: new ApiKeyCredential(secret).authHeader(),
				noRetry: true,
				maxRetries: 0
			});
			return "ok";
		} catch (error) {
			if (error instanceof WakaTimeError) {
				if (error.status === 401 || error.status === 403) return "missing";
				if (error.status === 400 || error.status === 422) return "ok";
			}
			return "unknown";
		}
	}
	async checkSameAccount(writeSecret, readSecret) {
		if (writeSecret === null || readSecret === null) return "unknown";
		return probeSameAccount(this.http, new ApiKeyCredential(writeSecret).authHeader(), new OauthCredential(readSecret).authHeader(), this.logger);
	}
	clearCredential(slot) {
		return this.queueWrite(() => this.applyClearCredential(slot));
	}
	async applyClearCredential(slot) {
		const targets = slot === void 0 ? ["write", "read"] : [slot];
		const locked = targets.filter((target) => this.envSecret(target) !== null);
		if (locked.length === targets.length) throw new CredentialInputError("env_locked");
		if (this.configManager.isReadOnly()) {
			await this.configManager.refresh();
			if (this.configManager.isReadOnly()) throw new ConfigReadOnlyError();
		}
		const stored = await this.config();
		if (!stored) {
			if (this.configManager.isReadOnly()) throw new ConfigReadOnlyError();
			if (this.configManager.isUnreadable()) throw new Error("config file is not readable");
			return locked;
		}
		const clearWrite = targets.includes("write") && !locked.includes("write");
		const clearRead = targets.includes("read") && !locked.includes("read");
		const writeEmpty = stored.writeCredential === void 0;
		const readEmpty = stored.readCredential === void 0;
		if ((!clearWrite || writeEmpty) && (!clearRead || readEmpty)) return locked;
		const now = Date.now();
		const { writeCredential: _write, writeScope: _scope, readCredential: _read, userId: _userId, username: _username, accountUpdatedAt: _accountAt, sameAccount: _same, ...rest } = stored;
		await this.setStored({
			...rest,
			version: 4,
			...clearWrite ? { writeCredentialUpdatedAt: now } : {
				...stored.writeCredential === void 0 ? {} : { writeCredential: stored.writeCredential },
				writeCredentialUpdatedAt: stored.writeCredentialUpdatedAt ?? 0,
				...stored.writeScope === void 0 ? {} : { writeScope: stored.writeScope }
			},
			...clearRead ? {
				readCredentialUpdatedAt: now,
				accountUpdatedAt: now
			} : {
				...stored.readCredential === void 0 ? {} : { readCredential: stored.readCredential },
				readCredentialUpdatedAt: stored.readCredentialUpdatedAt ?? 0,
				...stored.userId === void 0 ? {} : { userId: stored.userId },
				...stored.username === void 0 ? {} : { username: stored.username },
				...stored.accountUpdatedAt === void 0 ? {} : { accountUpdatedAt: stored.accountUpdatedAt }
			}
		});
		return locked;
	}
	async getStatus(options = {}) {
		const stored = await this.config();
		const writeSecret = await this.slotSecret("write");
		const readSecret = await this.slotSecret("read");
		const write = this.slotStatus("write", stored, writeSecret);
		const read = this.slotStatus("read", stored, readSecret);
		const configured = writeSecret !== null;
		const sameAccount = write.fromEnv || read.fromEnv ? "unknown" : this.sameAccountOf(stored);
		const base = {
			configured,
			fromEnv: write.fromEnv || read.fromEnv,
			write,
			read,
			sameAccount,
			...stored?.writeScope === void 0 || write.fromEnv ? {} : { writeScope: stored.writeScope }
		};
		if (readSecret === null || options.resolveAccount === false) return base;
		const username = await this.resolveUsername(stored);
		return username === void 0 ? base : {
			...base,
			username
		};
	}
	slotStatus(slot, stored, secret) {
		const fromEnv = this.envSecret(slot) !== null;
		if (secret === null) return {
			configured: false,
			fromEnv
		};
		const record = this.storedSlot(stored, slot);
		return {
			configured: true,
			fromEnv,
			maskedSecret: maskCredential(secret),
			...record === void 0 || fromEnv ? {} : { updatedAt: record.updatedAt }
		};
	}
	async validateReadSecret(secret) {
		const header = new OauthCredential(secret).authHeader();
		try {
			return await this.fetchUserProfile(header);
		} catch (error) {
			if (!(error instanceof WakaTimeError) || error.status !== 401 && error.status !== 403) throw error;
			await this.http.request(`${SUMMARIES_PATH}?range=${CLOUD_SUMMARY_RANGE}`, {
				method: "GET",
				auth: header,
				maxRetries: 1
			});
			return {};
		}
	}
	async fetchUserProfile(header, signal) {
		const user = (await this.http.request(USER_INFO_PATH, {
			method: "GET",
			auth: header,
			maxRetries: 1,
			signal
		}))?.data;
		if (typeof user !== "object" || user === null) throw new WakaTimeError(0, "unexpected profile response");
		const id = typeof user.id === "string" ? user.id.trim() : "";
		const hasUsername = typeof user.username === "string" && user.username.trim() !== "";
		const hasName = typeof user.full_name === "string" && user.full_name.trim() !== "";
		if (id === "" && !hasUsername && !hasName) throw new WakaTimeError(0, "unexpected profile response");
		return {
			userId: user.id,
			username: pickUsername(user)
		};
	}
	async slotSecret(slot) {
		const fromEnv = this.envSecret(slot);
		if (fromEnv !== null) return fromEnv;
		const stored = await this.config();
		return this.storedSlot(stored, slot)?.secret ?? null;
	}
	storedSlot(stored, slot) {
		return slot === "write" ? stored?.writeCredential : stored?.readCredential;
	}
	sameAccountOf(stored) {
		const record = stored?.sameAccount;
		if (record === void 0) return "unknown";
		if (record.writeUpdatedAt !== (stored?.writeCredentialUpdatedAt ?? 0)) return "unknown";
		if (record.readUpdatedAt !== (stored?.readCredentialUpdatedAt ?? 0)) return "unknown";
		return record.verdict;
	}
	async config() {
		if (this.configManager.isReadOnly()) {
			this.stored = null;
			this.loaded = true;
			return null;
		}
		if (!this.loaded) {
			this.stored = await this.configManager.load();
			this.loaded = true;
			return this.stored;
		}
		const refreshed = await this.configManager.refresh();
		if (refreshed !== null) this.stored = refreshed;
		return this.stored;
	}
	async setStored(next) {
		this.stored = await this.configManager.save(next);
		this.loaded = true;
		for (const listener of [...this.listeners]) listener();
	}
	async saveQuietly(next) {
		this.stored = await this.configManager.save(next);
		this.loaded = true;
	}
	envSecret(slot) {
		const name = slot === "write" ? ENV_API_KEY : ENV_OAUTH_TOKEN;
		const token = process.env[name]?.trim();
		if (!token) return null;
		if (!this.envWarned.has(slot) && !detectSlotCredential(token, slot).ok) {
			this.envWarned.add(slot);
			this.logger?.warn?.(`[wakatime] ${name} does not look like a valid ${slot === "write" ? "WakaTime API key" : "OAuth access token"}, the slot may never work`);
		}
		return token;
	}
	async resolveUsername(stored) {
		const cached = typeof stored?.username === "string" ? stored.username.trim() : "";
		if (cached && !isAnonymousPlaceholder(cached)) return cached;
		if (this.profileFailureAt > 0 && Date.now() - this.profileFailureAt < 36e5) return void 0;
		try {
			const secret = await this.slotSecret("read");
			if (secret === null || stored === null) return void 0;
			const profile = await withTimeout((signal) => this.fetchUserProfile(new OauthCredential(secret).authHeader(), signal), USER_PROFILE_STATUS_TIMEOUT_MS);
			if (profile.username !== void 0 && profile.username !== cached) await this.saveQuietly({
				...stored,
				...profile.userId === void 0 ? {} : { userId: profile.userId },
				username: profile.username,
				accountUpdatedAt: Date.now()
			});
			this.profileFailureAt = profile.username === void 0 ? Date.now() : 0;
			return profile.username;
		} catch {
			this.profileFailureAt = Date.now();
			return;
		}
	}
};
const warnedAt = /* @__PURE__ */ new Map();
function warnThrottled(logger, key, message) {
	const warn = logger?.warn;
	if (warn === void 0) return;
	const now = Date.now();
	const last = warnedAt.get(key);
	if (last !== void 0 && now - last < 3e5) return;
	warnedAt.set(key, now);
	warn(message);
}
//#endregion
//#region src/collector/readers.ts
function contentTextLength(content) {
	let total = 0;
	for (const block of content) if (block.type === "text" && "text" in block) total += String(block.text).length;
	return total;
}
function readPromptLength(session, event) {
	try {
		const projected = session.deriveEventMessage(event);
		if (projected !== null) return contentTextLength(projected.content);
	} catch {}
	try {
		const derived = deriveEventMessage(event);
		if (derived !== null) return contentTextLength(derived.content);
	} catch {}
	const content = event.data.content;
	return Array.isArray(content) ? contentTextLength(content) : 0;
}
function readPtcDispatch(event, logger) {
	const type = event.type;
	if (type !== "tool/ptc-dispatch") {
		if (type !== "tool/ptc-dispatch-start" && type.startsWith("tool/ptc-")) warnThrottled(logger, "ptc-unknown-" + type, "[wakatime] unknown PTC event " + type + "; its sub-calls are not counted");
		return;
	}
	const name = event.data?.name;
	if (typeof name === "string" && name !== "") return { name };
	warnThrottled(logger, "ptc-shape", "[wakatime] tool/ptc-dispatch payload has no usable name; skipping this sub-call");
}
function readUsage(event, logger) {
	if (event.data.usage !== void 0) return normalizeUsage(event.data.usage, logger);
	try {
		const fromStream = lastAssistantStreamChunk(event.data.stream, "usage");
		if (fromStream !== void 0) return normalizeUsage(fromStream.usage, logger);
	} catch {}
	const fallback = readUsageFallback(event.data.stream);
	return fallback === void 0 ? void 0 : normalizeUsage(fallback, logger);
}
function readUsageFallback(stream) {
	try {
		let usage;
		for (const record of stream) if (record.type === "chunk" && record.chunk.type === "usage") usage = record.chunk.usage;
		return usage;
	} catch {
		return;
	}
}
function readCount(value) {
	return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : void 0;
}
function normalizeUsage(raw, logger) {
	if (typeof raw !== "object" || raw === null) {
		warnThrottled(logger, "usage-shape", "[wakatime] assistant usage is not an object; token counts ignored");
		return;
	}
	const record = raw;
	const inputTokens = readCount(record.inputTokens);
	const outputTokens = readCount(record.outputTokens);
	if (inputTokens === void 0 || outputTokens === void 0) warnThrottled(logger, "usage-required", "[wakatime] assistant usage has a non-numeric input/output count; the invalid side is counted as 0");
	const usage = {
		inputTokens: inputTokens ?? 0,
		outputTokens: outputTokens ?? 0
	};
	for (const [field, label] of [
		["totalTokens", "totalTokens"],
		["cacheReadTokens", "cacheReadTokens"],
		["cacheWriteTokens", "cacheWriteTokens"],
		["reasoningTokens", "reasoningTokens"]
	]) {
		const value = readCount(record[field]);
		if (value !== void 0) usage[field] = value;
		else if (record[field] !== void 0) warnThrottled(logger, "usage-" + label, "[wakatime] assistant usage field " + label + " is not a finite non-negative number; it is dropped");
	}
	return usage;
}
function readFirstTokenTime(stream) {
	try {
		const time = assistantStreamFirstTokenTime(stream);
		if (time !== void 0) return time;
	} catch {}
	return firstTokenTimeFallback(stream);
}
function firstTokenTimeFallback(stream) {
	try {
		return firstTokenTimeFallbackScan(stream);
	} catch {
		return;
	}
}
function firstTokenTimeFallbackScan(stream) {
	for (const record of stream) {
		if (record.type === "chunk") {
			if (isTokenDeltaFallback(record.chunk)) return record.time;
			continue;
		}
		if (record.type === "tool-call-chunks" && record.name !== void 0) return record.time0;
		const fragments = record.type === "tool-call-chunks" ? record.args : record.texts;
		let time = record.time0;
		for (let index = 0; index < fragments.length; index += 1) {
			if (index > 0) time += record.dt[index - 1] ?? 0;
			const fragment = fragments[index];
			if (fragment === void 0) continue;
			if (fragment !== "") return time;
		}
	}
}
function isTokenDeltaFallback(chunk) {
	switch (chunk.type) {
		case "text-delta":
		case "reasoning-delta": return chunk.text !== "";
		case "tool-call-delta": return chunk.argumentsDelta !== "" || chunk.name !== void 0;
		default: return false;
	}
}
//#endregion
//#region src/collector/index.ts
function estimateTokens(chars) {
	return Math.round(chars / PROMPT_TOKEN_ESTIMATE_DIVISOR);
}
function stepKey(sessionId, turn, step) {
	return `${sessionId}\u0000${turn}\u0000${step}`;
}
function isUserAuthored(message) {
	const kind = message.source?.kind;
	return kind === void 0 || kind === "user";
}
var SessionEventCollector = class {
	options;
	promptLengths = /* @__PURE__ */ new Map();
	pendingPromptChars = /* @__PURE__ */ new Map();
	stepTimings = /* @__PURE__ */ new Map();
	constructor(options) {
		this.options = options;
	}
	trimSessions(map) {
		while (map.size > 512) {
			const oldest = map.keys().next().value;
			if (oldest === void 0) return;
			map.delete(oldest);
		}
	}
	attach(ctx) {
		ctx.on("session/event", (session, event) => {
			this.handle(session, event);
		});
	}
	recordToolCall(session, eventTime, toolName) {
		if (typeof toolName !== "string" || toolName === "") {
			warnThrottled(this.options.logger, "tool-name", "[wakatime] tool event carries no usable tool name; skipping this call");
			return;
		}
		this.options.stats.recordToolCall(session.id);
		const project = this.options.project.detect(session.header.cwd);
		const heartbeat = {
			entity: `tool:${toolName}`,
			type: "app",
			time: Math.floor(eventTime / 1e3),
			category: HEARTBEAT_CATEGORY_TOOL,
			project: project.project,
			branch: project.branch,
			ai_session: AI_SESSION_GLOBAL_ID,
			machine_name: machineName(),
			user_agent: userAgent()
		};
		this.options.heartbeat.enqueue(heartbeat);
	}
	handle(session, event) {
		try {
			this.dispatch(session, event);
		} catch (error) {
			this.options.logger?.warn?.("[wakatime] failed to handle session event: " + String(error));
		}
	}
	dispatch(session, event) {
		switch (event.type) {
			case "user/message": {
				if (!isUserAuthored(event.data)) break;
				const promptLength = readPromptLength(session, event);
				this.promptLengths.set(session.id, promptLength);
				this.options.stats.recordUserMessage(session.id, promptLength, estimateTokens(promptLength));
				this.pendingPromptChars.set(session.id, (this.pendingPromptChars.get(session.id) ?? 0) + promptLength);
				this.trimSessions(this.promptLengths);
				this.trimSessions(this.pendingPromptChars);
				break;
			}
			case "step/start":
				this.stepTimings.set(stepKey(session.id, event.data.turn, event.data.step), { stepStartTime: event.time });
				if (this.stepTimings.size > 512) {
					const now = Date.now();
					for (const [key, timing] of this.stepTimings) {
						const startedAt = timing.stepStartTime;
						if (startedAt !== null && now - startedAt > 18e5) this.stepTimings.delete(key);
					}
					while (this.stepTimings.size > 512) {
						const oldest = this.stepTimings.keys().next().value;
						if (oldest === void 0) break;
						this.stepTimings.delete(oldest);
					}
				}
				break;
			case "assistant/message": {
				const usage = readUsage(event, this.options.logger);
				const promptLength = this.promptLengths.get(session.id) ?? 0;
				this.options.stats.recordAssistant(session.id, usage, promptLength);
				const key = stepKey(session.id, event.data.turn, event.data.step);
				const timing = this.stepTimings.get(key);
				this.stepTimings.delete(key);
				const firstTokenTime = readFirstTokenTime(event.data.stream);
				if (timing?.stepStartTime != null && firstTokenTime != null) this.options.stats.recordThinking(session.id, firstTokenTime - timing.stepStartTime);
				const project = this.options.project.detect(session.header.cwd);
				const heartbeat = {
					entity: session.id,
					type: "app",
					time: Math.floor(event.time / 1e3),
					category: HEARTBEAT_CATEGORY_AI,
					project: project.project,
					branch: project.branch,
					ai_session: AI_SESSION_GLOBAL_ID,
					machine_name: machineName(),
					user_agent: userAgent()
				};
				if (usage) {
					heartbeat.ai_input_tokens = usage.inputTokens;
					heartbeat.ai_output_tokens = usage.outputTokens;
					heartbeat.ai_cached_input_tokens = usage.cacheReadTokens;
				}
				const pendingPromptChars = this.pendingPromptChars.get(session.id) ?? 0;
				if (pendingPromptChars > 0) {
					this.pendingPromptChars.delete(session.id);
					heartbeat.ai_prompt_length = pendingPromptChars;
				}
				this.options.heartbeat.enqueue(heartbeat);
				break;
			}
			case "tool/call":
				this.recordToolCall(session, event.time, event.data.name);
				break;
			default: {
				const ptc = readPtcDispatch(event, this.options.logger);
				if (ptc !== void 0) this.recordToolCall(session, event.time, ptc.name);
				break;
			}
		}
	}
};
//#endregion
//#region src/config.ts
const Config = Schema.object({
	enabled: Schema.boolean().default(true),
	locale: Schema.union([Schema.const("zh-CN"), Schema.const("en-US")]).default("zh-CN"),
	reportInterval: Schema.number().min(1).max(REPORT_INTERVAL_MAX_SECONDS).default(60),
	reportEnabled: Schema.boolean().default(true),
	includeTokens: Schema.boolean().default(true),
	includePrompts: Schema.boolean().default(true),
	debug: Schema.boolean().default(false),
	tableBorders: Schema.boolean().default(true),
	digitGrouping: Schema.union([Schema.const("thousand"), Schema.const("myriad")]).default("thousand")
});
//#endregion
//#region src/config-manager/merge.ts
function numberOr$1(value, fallback) {
	return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : fallback;
}
function normalizeSlot(value, type) {
	if (typeof value !== "object" || value === null) return void 0;
	const raw = value;
	if (typeof raw.secret !== "string" || raw.secret.trim() === "") return void 0;
	if (raw.type !== type) return void 0;
	return {
		secret: raw.secret.trim(),
		type,
		updatedAt: numberOr$1(raw.updatedAt, 0)
	};
}
function normalizeSameAccount(value) {
	if (typeof value !== "object" || value === null) return void 0;
	const raw = value;
	if (raw.verdict !== "same" && raw.verdict !== "different" && raw.verdict !== "unknown") return void 0;
	return {
		verdict: raw.verdict,
		writeUpdatedAt: numberOr$1(raw.writeUpdatedAt, 0),
		readUpdatedAt: numberOr$1(raw.readUpdatedAt, 0),
		checkedAt: numberOr$1(raw.checkedAt, 0)
	};
}
function normalizeSettings(value) {
	if (typeof value !== "object" || value === null) return void 0;
	const raw = value;
	const settings = {};
	if (typeof raw.enabled === "boolean") settings.enabled = raw.enabled;
	if (typeof raw.reportEnabled === "boolean") settings.reportEnabled = raw.reportEnabled;
	if (typeof raw.includeTokens === "boolean") settings.includeTokens = raw.includeTokens;
	if (typeof raw.includePrompts === "boolean") settings.includePrompts = raw.includePrompts;
	if (typeof raw.debug === "boolean") settings.debug = raw.debug;
	if (typeof raw.tableBorders === "boolean") settings.tableBorders = raw.tableBorders;
	if (typeof raw.reportInterval === "number" && Number.isFinite(raw.reportInterval) && raw.reportInterval >= 1 && raw.reportInterval <= 3600) settings.reportInterval = raw.reportInterval;
	if (raw.digitGrouping === "thousand" || raw.digitGrouping === "myriad") settings.digitGrouping = raw.digitGrouping;
	if (typeof raw.locale === "string" && SUPPORTED_LANGUAGES.includes(raw.locale)) settings.locale = raw.locale;
	return settings;
}
function normalizeStoredConfig(value) {
	if (typeof value !== "object" || value === null) return null;
	const raw = value;
	if (raw.version !== 4) return null;
	const settings = normalizeSettings(raw.settings) ?? {};
	const write = normalizeSlot(raw.writeCredential, "api_key");
	const read = normalizeSlot(raw.readCredential, "oauth");
	const sameAccount = normalizeSameAccount(raw.sameAccount);
	return {
		version: 4,
		settings,
		...write === void 0 ? {} : { writeCredential: write },
		...read === void 0 ? {} : { readCredential: read },
		...typeof raw.writeCredentialUpdatedAt === "number" ? { writeCredentialUpdatedAt: numberOr$1(raw.writeCredentialUpdatedAt, 0) } : {},
		...typeof raw.readCredentialUpdatedAt === "number" ? { readCredentialUpdatedAt: numberOr$1(raw.readCredentialUpdatedAt, 0) } : {},
		...typeof raw.settingsUpdatedAt === "number" ? { settingsUpdatedAt: numberOr$1(raw.settingsUpdatedAt, 0) } : {},
		...typeof raw.userId === "string" && raw.userId !== "" ? { userId: raw.userId } : {},
		...typeof raw.username === "string" && raw.username !== "" ? { username: raw.username } : {},
		...typeof raw.accountUpdatedAt === "number" ? { accountUpdatedAt: numberOr$1(raw.accountUpdatedAt, 0) } : {},
		...raw.writeScope === "ok" || raw.writeScope === "missing" || raw.writeScope === "unknown" ? { writeScope: raw.writeScope } : {},
		...sameAccount === void 0 ? {} : { sameAccount }
	};
}
function laterThan(desiredStamp, diskStamp) {
	return desiredStamp >= diskStamp;
}
function mergeConfig(disk, desired) {
	if (!disk) return desired;
	const writeStamp = Math.max(disk.writeCredentialUpdatedAt ?? 0, desired.writeCredentialUpdatedAt ?? 0);
	const useDesiredWrite = laterThan(desired.writeCredentialUpdatedAt ?? 0, disk.writeCredentialUpdatedAt ?? 0);
	const writeCredential = useDesiredWrite ? desired.writeCredential : disk.writeCredential;
	const writeScope = useDesiredWrite ? desired.writeScope : disk.writeScope;
	const readStamp = Math.max(disk.readCredentialUpdatedAt ?? 0, desired.readCredentialUpdatedAt ?? 0);
	const readCredential = laterThan(desired.readCredentialUpdatedAt ?? 0, disk.readCredentialUpdatedAt ?? 0) ? desired.readCredential : disk.readCredential;
	const desiredSame = desired.sameAccount;
	const diskSame = disk.sameAccount;
	const sameAccount = desiredSame === void 0 ? diskSame : diskSame === void 0 ? desiredSame : desiredSame.checkedAt >= diskSame.checkedAt ? desiredSame : diskSame;
	const settings = laterThan(desired.settingsUpdatedAt ?? 0, disk.settingsUpdatedAt ?? 0) ? {
		...disk.settings ?? {},
		...desired.settings ?? {}
	} : {
		...desired.settings ?? {},
		...disk.settings ?? {}
	};
	const account = laterThan(desired.accountUpdatedAt ?? 0, disk.accountUpdatedAt ?? 0) ? desired : disk;
	return {
		version: 4,
		settings,
		...writeCredential === void 0 ? {} : { writeCredential },
		...readCredential === void 0 ? {} : { readCredential },
		writeCredentialUpdatedAt: writeStamp,
		readCredentialUpdatedAt: readStamp,
		settingsUpdatedAt: Math.max(disk.settingsUpdatedAt ?? 0, desired.settingsUpdatedAt ?? 0),
		...account.userId === void 0 ? {} : { userId: account.userId },
		...account.username === void 0 ? {} : { username: account.username },
		...writeScope === void 0 ? {} : { writeScope },
		...sameAccount === void 0 ? {} : { sameAccount },
		accountUpdatedAt: Math.max(disk.accountUpdatedAt ?? 0, desired.accountUpdatedAt ?? 0)
	};
}
//#endregion
//#region src/heartbeat/compress.ts
function addCounter(left, right) {
	if (left === void 0 && right === void 0) return void 0;
	return (left ?? 0) + (right ?? 0);
}
function mergeEntries(earlier, later, combineAttempts) {
	const base = earlier.heartbeat;
	const merged = { ...base };
	const inputTokens = addCounter(base.ai_input_tokens, later.heartbeat.ai_input_tokens);
	const outputTokens = addCounter(base.ai_output_tokens, later.heartbeat.ai_output_tokens);
	const promptLength = addCounter(base.ai_prompt_length, later.heartbeat.ai_prompt_length);
	const lineChanges = addCounter(base.ai_line_changes, later.heartbeat.ai_line_changes);
	const cachedInputTokens = addCounter(base.ai_cached_input_tokens, later.heartbeat.ai_cached_input_tokens);
	if (inputTokens !== void 0) merged.ai_input_tokens = inputTokens;
	if (outputTokens !== void 0) merged.ai_output_tokens = outputTokens;
	if (promptLength !== void 0) merged.ai_prompt_length = promptLength;
	if (lineChanges !== void 0) merged.ai_line_changes = lineChanges;
	if (cachedInputTokens !== void 0) merged.ai_cached_input_tokens = cachedInputTokens;
	return {
		heartbeat: merged,
		enqueuedAt: Math.min(earlier.enqueuedAt, later.enqueuedAt),
		attempts: combineAttempts(earlier.attempts, later.attempts)
	};
}
function mergeAdjacentEntries(earlier, later) {
	return mergeEntries(earlier, later, Math.max);
}
function mergeSameIdentity(left, right) {
	const [earlier, later] = left.enqueuedAt <= right.enqueuedAt ? [left, right] : [right, left];
	return mergeEntries(earlier, later, Math.min);
}
function trimReportLog(entries, taskLimit = 500, batchLimit = 50) {
	const tasks = [];
	const batches = [];
	for (const entry of entries) if (entry.kind === "task") tasks.push(entry);
	else batches.push(entry);
	return [...tasks.slice(-taskLimit), ...batches.slice(-batchLimit)];
}
function compressPendingQueue(queue, limit) {
	if (queue.length <= limit) return {
		queue: [...queue],
		merged: 0
	};
	const need = queue.length - limit;
	const next = [];
	let merged = 0;
	let index = 0;
	while (index < queue.length) {
		const first = queue[index];
		if (first === void 0) break;
		const second = queue[index + 1];
		if (merged < need && second !== void 0) {
			next.push(mergeAdjacentEntries(first, second));
			merged += 1;
			index += 2;
			continue;
		}
		next.push(first);
		index += 1;
	}
	return {
		queue: next,
		merged
	};
}
//#endregion
//#region src/heartbeat/identity.ts
function heartbeatKeyOf(entry) {
	const category = entry.heartbeat.category ?? "";
	return `${entry.heartbeat.time}|${entry.heartbeat.entity}|${entry.heartbeat.type}|${category}`;
}
function heartbeatMergeKeyOf(entry) {
	const project = entry.heartbeat.project ?? "";
	const branch = entry.heartbeat.branch ?? "";
	return `${heartbeatKeyOf(entry)}|${project}|${branch}`;
}
//#endregion
//#region src/heartbeat/index.ts
var HeartbeatEngineImpl = class {
	http;
	tokenProvider;
	options;
	queue = [];
	failed = [];
	batches = [];
	tasks = [];
	pushing = false;
	inFlight;
	inFlightBatch = [];
	lastRejectLoggedAt = 0;
	retryableFailureStreak = 0;
	breakerOpenUntil = 0;
	lastSuccessAt = null;
	credentialRejected = null;
	singleBatch = false;
	constructor(http, tokenProvider, options) {
		this.http = http;
		this.tokenProvider = tokenProvider;
		this.options = options;
	}
	updateOptions(patch) {
		this.options = {
			...this.options,
			...patch
		};
	}
	enqueue(heartbeat) {
		if (!this.options.enabled) return;
		this.appendEntry({
			heartbeat: this.prepare(heartbeat),
			enqueuedAt: Date.now(),
			attempts: 0
		});
	}
	appendEntry(entry) {
		const index = this.findSameIdentity(entry);
		const existing = index >= 0 ? this.queue[index] : void 0;
		if (existing !== void 0) this.queue[index] = mergeSameIdentity(existing, entry);
		else this.queue.push(entry);
		this.compressIfNeeded();
		this.notifyPending();
	}
	findSameIdentity(entry) {
		const key = heartbeatMergeKeyOf(entry);
		for (let index = this.queue.length - 1; index >= 0; index -= 1) {
			const candidate = this.queue[index];
			if (candidate === void 0) continue;
			if (candidate.heartbeat.time !== entry.heartbeat.time) continue;
			if (heartbeatMergeKeyOf(candidate) === key) return index;
		}
		return -1;
	}
	async push() {
		if (!this.options.enabled) return false;
		if (this.pushing) return false;
		if (Date.now() < this.breakerOpenUntil) return false;
		if (this.batchSize() === 0) return false;
		this.pushing = true;
		const task = (async () => {
			for (let round = 0; round < 4; round += 1) {
				const next = this.batchSize();
				if (next === 0) break;
				await this.deliverBatch(next);
				if (Date.now() < this.breakerOpenUntil) break;
			}
		})();
		this.inFlight = task;
		try {
			await task;
		} finally {
			this.pushing = false;
			this.inFlight = void 0;
		}
		return true;
	}
	async whenIdle() {
		const deadline = Date.now() + IDLE_WAIT_TIMEOUT_MS;
		for (let round = 0; round < 3; round += 1) {
			const task = this.inFlight;
			if (task === void 0) return true;
			const remaining = deadline - Date.now();
			if (remaining <= 0) break;
			await Promise.race([task.catch(() => {}), delay(remaining)]);
		}
		return this.inFlight === void 0;
	}
	async deliverBatch(size) {
		const batch = this.queue.splice(0, size);
		this.inFlightBatch = batch;
		try {
			const results = await this.deliver(batch.map((entry) => entry.heartbeat));
			const failures = [];
			for (let index = 0; index < batch.length; index += 1) {
				const error = results[index];
				const entry = batch[index];
				if (error !== void 0 && entry !== void 0) failures.push({
					entry,
					error
				});
			}
			if (failures.length > 0 && failures.length < batch.length) {
				this.lastSuccessAt = Date.now();
				this.notePushSuccess();
			}
			if (failures.length === 0) {
				this.singleBatch = false;
				this.lastRejectLoggedAt = 0;
				this.credentialRejected = null;
				this.lastSuccessAt = Date.now();
				this.notePushSuccess();
				this.appendBatchReport({
					kind: "batch",
					count: batch.length,
					ok: true,
					...detailOf(batch)
				});
				this.log("info", `[wakatime] pushed ${batch.length} heartbeats`);
				return;
			}
			const rejected = failures.filter((item) => isCredentialRejected(item.error));
			const rateLimited = failures.filter((item) => !isCredentialRejected(item.error) && isRateLimited(item.error));
			const retryable = failures.filter((item) => !isCredentialRejected(item.error) && !isRateLimited(item.error));
			if (rejected.length === 0) {
				this.lastRejectLoggedAt = 0;
				this.credentialRejected = null;
			}
			for (const { entry, error } of retryable) {
				const attempts = this.suppressesAttempt(error) ? entry.attempts : entry.attempts + 1;
				if (isTerminalError(error) || attempts >= 3) this.appendFailedTask({
					...entry,
					attempts
				}, error.message);
				else this.queue.push({
					...entry,
					attempts
				});
			}
			if (retryable.length > 0) {
				const reason = retryable[0]?.error.message ?? "unknown";
				this.appendBatchReport({
					kind: "batch",
					count: retryable.length,
					ok: false,
					error: reason,
					...detailOf(retryable.map((item) => item.entry))
				});
				if (retryable.length === batch.length) this.noteRetryableFailure();
				this.log("warn", `[wakatime] push partially failed: ${retryable.length}/${batch.length} heartbeats rejected: ${reason}`);
			}
			if (rateLimited.length > 0) {
				this.queue.push(...rateLimited.map((item) => item.entry));
				const now = Date.now();
				if (now - this.lastRejectLoggedAt >= 3e5) {
					this.lastRejectLoggedAt = now;
					this.appendBatchReport({
						kind: "batch",
						count: rateLimited.length,
						ok: false,
						error: "rate limited",
						...detailOf(rateLimited.map((item) => item.entry))
					});
					this.log("warn", `[wakatime] rate limited for ${rateLimited.length} heartbeat(s), kept in queue`);
				}
			}
			if (rejected.length > 0) {
				this.queue.push(...rejected.map((item) => item.entry));
				const message = rejected[0]?.error.message ?? "credential rejected";
				this.credentialRejected = {
					message,
					at: Date.now()
				};
				const now = Date.now();
				if (now - this.lastRejectLoggedAt >= 3e5) {
					this.lastRejectLoggedAt = now;
					this.appendBatchReport({
						kind: "batch",
						count: rejected.length,
						ok: false,
						error: message,
						...detailOf(rejected.map((item) => item.entry))
					});
				}
				this.log("warn", `[wakatime] credential rejected for ${rejected.length} heartbeat(s), kept in queue: ${message}`);
			}
		} catch (error) {
			if (error instanceof NotAuthenticatedError) {
				this.queue.push(...batch);
				const now = Date.now();
				if (now - this.lastRejectLoggedAt >= 3e5) {
					this.lastRejectLoggedAt = now;
					this.log("warn", "[wakatime] write credential missing or rejected, heartbeats stay queued");
				}
				return;
			}
			const message = error.message;
			if (error instanceof WakaTimeError && error.status === 413 && batch.length > 1) {
				this.singleBatch = true;
				this.queue.push(...batch);
				this.log("warn", `[wakatime] batch payload too large (${batch.length} heartbeats), retrying one by one`);
				return;
			}
			if (error instanceof WakaTimeError && error.status === 429) {
				this.queue.push(...batch);
				const now = Date.now();
				if (now - this.lastRejectLoggedAt >= 3e5) {
					this.lastRejectLoggedAt = now;
					this.appendBatchReport({
						kind: "batch",
						count: batch.length,
						ok: false,
						error: message,
						...detailOf(batch)
					});
					this.log("warn", `[wakatime] rate limited by the server, heartbeats stay queued: ${message}`);
				}
				return;
			}
			if (isCredentialRejected(error)) {
				this.queue.push(...batch);
				this.credentialRejected = {
					message,
					at: Date.now()
				};
				const now = Date.now();
				if (now - this.lastRejectLoggedAt >= 3e5) {
					this.lastRejectLoggedAt = now;
					this.appendBatchReport({
						kind: "batch",
						count: batch.length,
						ok: false,
						error: message,
						...detailOf(batch)
					});
				}
				this.log("warn", `[wakatime] credential rejected, heartbeat kept in queue: ${message}`);
				return;
			}
			const terminal = isTerminalError(error);
			for (const entry of batch) {
				const attempts = this.suppressesAttempt(error) ? entry.attempts : entry.attempts + 1;
				if (terminal || attempts >= 3) this.appendFailedTask({
					...entry,
					attempts
				}, message);
				else this.queue.push({
					...entry,
					attempts
				});
			}
			this.appendBatchReport({
				kind: "batch",
				count: batch.length,
				ok: false,
				error: message,
				...detailOf(batch)
			});
			this.log("warn", `[wakatime] push failed (${terminal ? "terminal" : "retryable"}): ${message}`);
			if (!terminal) this.noteRetryableFailure();
		} finally {
			this.inFlightBatch = [];
			this.compressIfNeeded();
			this.notifyPending();
		}
	}
	suppressesAttempt(error) {
		if (!(error instanceof WakaTimeError)) return false;
		return error.status === 0 || error.status >= 500;
	}
	noteRetryableFailure() {
		this.retryableFailureStreak += 1;
		if (this.retryableFailureStreak < 10) return;
		this.breakerOpenUntil = Date.now() + PUSH_FAILURE_BREAKER_COOLDOWN_MS;
		this.retryableFailureStreak = 0;
		this.log("warn", `[wakatime] push keeps failing, pausing for ${Math.round(PUSH_FAILURE_BREAKER_COOLDOWN_MS / 1e3)}s; heartbeats stay queued`);
	}
	notePushSuccess() {
		this.retryableFailureStreak = 0;
		this.breakerOpenUntil = 0;
	}
	retryFailedTask(id) {
		const index = this.failed.findIndex((task) => task.id === id);
		if (index < 0) return false;
		const [task] = this.failed.splice(index, 1);
		if (!task) return false;
		this.appendEntry({
			heartbeat: task.heartbeat,
			enqueuedAt: Date.now(),
			attempts: 0
		});
		for (const entry of this.tasks) if (entry.taskId === id && entry.state === "failed") entry.state = "retried";
		if (!this.options.enabled) this.log("warn", "[wakatime] reporting is disabled, the retried task stays queued until it is enabled");
		this.log("info", `[wakatime] failed task ${id} requeued for retry`);
		this.notifyPending();
		return true;
	}
	restorePending(state) {
		const restoredByKey = /* @__PURE__ */ new Map();
		for (const entry of state.queue) {
			const key = heartbeatMergeKeyOf(entry);
			const existing = restoredByKey.get(key);
			restoredByKey.set(key, existing === void 0 ? { ...entry } : mergeSameIdentity(existing, entry));
		}
		const memoryIndex = /* @__PURE__ */ new Map();
		this.queue.forEach((entry, index) => {
			const key = heartbeatMergeKeyOf(entry);
			if (!memoryIndex.has(key)) memoryIndex.set(key, index);
		});
		const appended = [];
		for (const [key, entry] of restoredByKey) {
			const index = memoryIndex.get(key);
			const target = index === void 0 ? void 0 : this.queue[index];
			if (index !== void 0 && target !== void 0) this.queue[index] = mergeSameIdentity(target, entry);
			else appended.push(entry);
		}
		const failedIds = new Set(this.failed.map((task) => task.id));
		const restoredFailed = state.failed.filter((task) => !failedIds.has(task.id));
		const batchIds = new Set(this.batches.map((entry) => entry.id));
		const taskIds = new Set(this.tasks.map((entry) => entry.id));
		const restoredBatches = state.report.filter((entry) => entry.kind !== "task" && !batchIds.has(entry.id));
		const restoredTasks = state.report.filter((entry) => entry.kind === "task" && !taskIds.has(entry.id));
		this.queue = [...appended, ...this.queue];
		const failedAll = [...restoredFailed.map((task) => ({ ...task })), ...this.failed];
		const batchesAll = [...restoredBatches.map((entry) => ({ ...entry })), ...this.batches];
		const tasksAll = [...restoredTasks.map((entry) => ({ ...entry })), ...this.tasks];
		this.failed = failedAll.slice(-500);
		this.batches = batchesAll.slice(-50);
		this.tasks = tasksAll.slice(-500);
		if (failedAll.length > this.failed.length) this.log("warn", `[wakatime] restored failed tasks over limit, dropped ${failedAll.length - this.failed.length}`);
		if (batchesAll.length > this.batches.length) this.log("warn", `[wakatime] restored batch reports over limit, dropped ${batchesAll.length - this.batches.length}`);
		if (tasksAll.length > this.tasks.length) this.log("warn", `[wakatime] restored task reports over limit, dropped ${tasksAll.length - this.tasks.length}`);
		this.compressIfNeeded();
		this.notifyPending();
	}
	resetTransmissionState() {
		this.credentialRejected = null;
		this.lastRejectLoggedAt = 0;
	}
	transmissionStatus() {
		return {
			queued: this.queue.length + this.inFlightBatch.length,
			failed: this.failed.length,
			lastSuccessAt: this.lastSuccessAt,
			rejected: this.credentialRejected === null ? null : { ...this.credentialRejected }
		};
	}
	pendingState() {
		return {
			queue: (this.inFlightBatch.length === 0 ? this.queue : [...this.inFlightBatch, ...this.queue]).map((entry) => ({ ...entry })),
			failed: this.failed.map((task) => ({ ...task })),
			report: this.reportLog().map((entry) => ({ ...entry }))
		};
	}
	reportLog() {
		return [...this.tasks, ...this.batches];
	}
	batchSize() {
		const backlog = this.queue.length;
		if (backlog === 0) return 0;
		if (this.singleBatch) return 1;
		if (backlog < 20) return 1;
		return Math.max(1, Math.min(25, Math.floor(backlog / 10)));
	}
	compressIfNeeded() {
		if (this.queue.length <= 5e3) return;
		const result = compressPendingQueue(this.queue, PENDING_QUEUE_LIMIT);
		this.queue = result.queue;
		this.log("warn", `[wakatime] pending queue over limit, compressed ${result.merged} heartbeats`);
	}
	appendBatchReport(entry) {
		this.batches.push({
			...entry,
			id: randomUUID(),
			time: Date.now()
		});
		if (this.batches.length > 50) this.batches.splice(0, this.batches.length - 50);
	}
	appendTaskReport(entry) {
		this.tasks.push({
			...entry,
			id: randomUUID(),
			time: Date.now()
		});
		if (this.tasks.length > 500) {
			const dropped = this.tasks.length - 500;
			this.tasks.splice(0, dropped);
			this.log("warn", `[wakatime] task report log over limit, dropped ${dropped} oldest entries`);
		}
	}
	appendFailedTask(entry, error) {
		const task = {
			id: randomUUID(),
			heartbeat: entry.heartbeat,
			attempts: entry.attempts,
			enqueuedAt: entry.enqueuedAt,
			failedAt: Date.now()
		};
		this.failed.push(task);
		if (this.failed.length > 500) {
			const dropped = this.failed.length - 500;
			this.failed.splice(0, dropped);
			this.log("warn", `[wakatime] failed task list over limit, dropped ${dropped} oldest entries`);
		}
		this.appendTaskReport({
			kind: "task",
			count: 1,
			ok: false,
			state: "failed",
			error,
			taskId: task.id,
			...detailOf([entry])
		});
	}
	async deliver(heartbeats) {
		const auth = await this.tokenProvider();
		if (heartbeats.length === 1) {
			await this.http.request(HEARTBEATS_PATH, {
				method: "POST",
				body: heartbeats[0],
				auth,
				maxRetries: 1
			});
			return [void 0];
		}
		const results = new Array(heartbeats.length).fill(void 0);
		for (let index = 0; index < heartbeats.length; index += 25) {
			const chunk = heartbeats.slice(index, index + 25);
			const response = await this.http.request(HEARTBEATS_BULK_PATH, {
				method: "POST",
				body: chunk,
				auth,
				maxRetries: 1
			});
			const chunkResults = this.bulkResults(response, chunk.length);
			for (let offset = 0; offset < chunkResults.length; offset += 1) results[index + offset] = chunkResults[offset];
		}
		return results;
	}
	bulkResults(response, expected) {
		const delivered = new Array(expected).fill(void 0);
		if (response === void 0 || response === null) return delivered;
		const entries = this.bulkResponseEntries(response);
		if (entries === null || entries.length !== expected) {
			const error = new WakaTimeError(0, "bulk heartbeat response shape not recognized");
			return new Array(expected).fill(error);
		}
		return entries.map((entry) => {
			const failure = this.bulkEntryFailure(entry);
			return failure === null ? void 0 : new WakaTimeError(failure.status, `bulk heartbeat rejected: ${failure.detail}`);
		});
	}
	bulkResponseEntries(response) {
		if (Array.isArray(response)) return response;
		if (typeof response !== "object" || response === null) return null;
		const record = response;
		if (Array.isArray(record.responses)) return record.responses;
		if (Array.isArray(record.data)) return record.data;
		return null;
	}
	bulkEntryFailure(entry) {
		if (Array.isArray(entry)) {
			const body = entry[0];
			const status = typeof entry[1] === "number" ? entry[1] : NaN;
			if (!Number.isFinite(status)) return {
				status: 0,
				detail: "bulk response entry without a status code"
			};
			if (status < 400) return null;
			return {
				status,
				detail: typeof body === "object" && body !== null ? String(body.error ?? body.message ?? JSON.stringify(body)) : String(body)
			};
		}
		if (typeof entry !== "object" || entry === null) return null;
		const record = entry;
		const code = typeof record.status_code === "number" ? record.status_code : typeof record.status === "number" ? record.status : null;
		const failure = record.error;
		if (!(failure !== void 0 && failure !== null && failure !== false && failure !== "") && (code === null || code < 400)) return null;
		return {
			status: code !== null && code >= 400 ? code : 400,
			detail: typeof failure === "string" ? failure : JSON.stringify(failure ?? code)
		};
	}
	prepare(heartbeat) {
		const copy = {
			entity: heartbeat.entity,
			type: heartbeat.type,
			time: heartbeat.time,
			category: heartbeat.category,
			project: heartbeat.project,
			branch: heartbeat.branch,
			language: heartbeat.language,
			lines: heartbeat.lines,
			ai_line_changes: heartbeat.ai_line_changes,
			is_write: heartbeat.is_write,
			ai_session: heartbeat.ai_session,
			machine_name: heartbeat.machine_name,
			user_agent: heartbeat.user_agent
		};
		if (this.options.includeTokens) {
			copy.ai_input_tokens = heartbeat.ai_input_tokens;
			copy.ai_output_tokens = heartbeat.ai_output_tokens;
			copy.ai_cached_input_tokens = heartbeat.ai_cached_input_tokens;
		}
		if (this.options.includePrompts) copy.ai_prompt_length = heartbeat.ai_prompt_length;
		return copy;
	}
	notifyPending() {
		this.options.onPendingChange?.(this.pendingState());
	}
	log(level, message) {
		this.options.logger?.[level]?.(message);
	}
};
function delay(ms) {
	return new Promise((resolve) => {
		setTimeout(resolve, ms).unref?.();
	});
}
function describeHeartbeats(entries) {
	const counts = /* @__PURE__ */ new Map();
	const projects = /* @__PURE__ */ new Set();
	const branches = /* @__PURE__ */ new Set();
	for (const { heartbeat } of entries) {
		if (heartbeat.category !== void 0) counts.set(heartbeat.category, (counts.get(heartbeat.category) ?? 0) + 1);
		if (heartbeat.project !== void 0 && heartbeat.project !== "") projects.add(heartbeat.project);
		if (heartbeat.branch !== void 0 && heartbeat.branch !== "") branches.add(heartbeat.branch);
	}
	const parts = [...counts].map(([category, count]) => count > 1 ? `${category} ×${count}` : category);
	const project = projects.size === 1 ? [...projects][0] : void 0;
	const branch = branches.size === 1 ? [...branches][0] : void 0;
	if (project !== void 0) parts.push(branch !== void 0 ? `${project}@${branch}` : project);
	return parts.join(" · ");
}
function detailOf(entries) {
	const detail = describeHeartbeats(entries);
	return detail === "" ? {} : { detail };
}
function isCredentialRejected(error) {
	if (!(error instanceof WakaTimeError)) return false;
	if (error.status === 401) return true;
	if (error.status !== 403) return false;
	const text = `${error.message} ${error.code ?? ""}`.toLowerCase();
	return /scope|permission|unauthor|credential|api key|token/.test(text);
}
function isRateLimited(error) {
	return error instanceof WakaTimeError && error.status === 429;
}
function isTerminalError(error) {
	if (!(error instanceof WakaTimeError)) return false;
	return error.status === 400 || error.status === 404 || error.status === 413 || error.status === 422;
}
const ENTITY_TYPES = [
	"file",
	"app",
	"domain",
	"url"
];
const CATEGORIES = [
	"coding",
	"debugging",
	"researching",
	"ai coding",
	"learning"
];
const STRING_FIELDS = [
	"project",
	"branch",
	"ai_session",
	"machine_name",
	"language",
	"user_agent"
];
const NUMBER_FIELDS = [
	"ai_input_tokens",
	"ai_output_tokens",
	"ai_prompt_length",
	"ai_line_changes",
	"ai_cached_input_tokens",
	"lines"
];
function normalizeHeartbeat(value) {
	if (typeof value !== "object" || value === null) return void 0;
	const raw = value;
	if (typeof raw.entity !== "string" || raw.entity === "") return void 0;
	if (typeof raw.type !== "string" || !ENTITY_TYPES.includes(raw.type)) return void 0;
	if (typeof raw.time !== "number" || !Number.isFinite(raw.time) || raw.time <= 0) return void 0;
	const heartbeat = {
		entity: raw.entity,
		type: raw.type,
		time: raw.time
	};
	if (typeof raw.category === "string" && CATEGORIES.includes(raw.category)) heartbeat.category = raw.category;
	for (const key of STRING_FIELDS) {
		const field = raw[key];
		if (typeof field === "string") heartbeat[key] = field;
	}
	for (const key of NUMBER_FIELDS) {
		const field = raw[key];
		if (typeof field === "number" && Number.isFinite(field) && field >= 0) heartbeat[key] = field;
	}
	if (typeof raw.is_write === "boolean") heartbeat.is_write = raw.is_write;
	return heartbeat;
}
function nonNegative(value, fallback) {
	return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : fallback;
}
function normalizePendingState(value, onDrop) {
	const state = {
		queue: [],
		failed: [],
		report: []
	};
	if (typeof value !== "object" || value === null) return state;
	const raw = value;
	const queueAll = [...Array.isArray(raw.buffer) ? raw.buffer : [], ...Array.isArray(raw.queue) ? raw.queue : []];
	const queueRaw = queueAll.slice(-5e3);
	if (queueAll.length > queueRaw.length) onDrop?.("queue", queueAll.length - queueRaw.length);
	const queueByKey = /* @__PURE__ */ new Map();
	for (const item of queueRaw) {
		if (typeof item !== "object" || item === null) continue;
		const candidate = "heartbeat" in item ? item : void 0;
		const heartbeat = normalizeHeartbeat(candidate ? candidate.heartbeat : item);
		if (!heartbeat) continue;
		const entry = {
			heartbeat,
			enqueuedAt: nonNegative(candidate?.enqueuedAt, 0),
			attempts: nonNegative(candidate?.attempts, 0)
		};
		const key = heartbeatMergeKeyOf(entry);
		const existing = queueByKey.get(key);
		queueByKey.set(key, existing === void 0 ? entry : mergeSameIdentity(existing, entry));
	}
	state.queue = [...queueByKey.values()];
	if (Array.isArray(raw.failed)) {
		const failedRaw = raw.failed.slice(-500);
		if (raw.failed.length > failedRaw.length) onDrop?.("failed", raw.failed.length - failedRaw.length);
		for (const item of failedRaw) {
			if (typeof item !== "object" || item === null) continue;
			const candidate = item;
			const heartbeat = normalizeHeartbeat(candidate.heartbeat);
			if (!heartbeat) continue;
			state.failed.push({
				id: typeof candidate.id === "string" && candidate.id !== "" ? candidate.id : randomUUID(),
				heartbeat,
				attempts: nonNegative(candidate.attempts, 3),
				enqueuedAt: nonNegative(candidate.enqueuedAt, 0),
				failedAt: nonNegative(candidate.failedAt, 0)
			});
		}
	}
	if (Array.isArray(raw.report)) {
		for (const item of raw.report) {
			if (typeof item !== "object" || item === null) continue;
			const candidate = item;
			const kind = candidate.kind === "task" ? "task" : "batch";
			const state2 = candidate.state === "failed" || candidate.state === "retried" ? candidate.state : void 0;
			const entry = {
				id: typeof candidate.id === "string" && candidate.id !== "" ? candidate.id : randomUUID(),
				time: nonNegative(candidate.time, 0),
				kind,
				count: nonNegative(candidate.count, 1),
				ok: candidate.ok === true
			};
			if (state2 !== void 0) entry.state = state2;
			if (typeof candidate.error === "string") entry.error = candidate.error;
			if (typeof candidate.detail === "string" && candidate.detail !== "") entry.detail = candidate.detail;
			if (typeof candidate.taskId === "string") entry.taskId = candidate.taskId;
			state.report.push(entry);
		}
		const reportBefore = state.report.length;
		state.report = trimReportLog(state.report);
		if (reportBefore > state.report.length) onDrop?.("report", reportBefore - state.report.length);
	}
	return state;
}
//#endregion
//#region src/stats/index.ts
const TOTAL_KEYS$2 = [
	"heartbeats",
	"toolCalls",
	"userMessages",
	"inputTokens",
	"outputTokens",
	"cacheReadTokens",
	"cacheWriteTokens",
	"reasoningTokens",
	"promptChars",
	"promptTokens",
	"thinkingMs"
];
function emptyTotals() {
	return {
		heartbeats: 0,
		toolCalls: 0,
		userMessages: 0,
		inputTokens: 0,
		outputTokens: 0,
		cacheReadTokens: 0,
		cacheWriteTokens: 0,
		reasoningTokens: 0,
		promptChars: 0,
		promptTokens: 0,
		thinkingMs: 0
	};
}
function normalizeTotals(value) {
	const totals = emptyTotals();
	if (typeof value !== "object" || value === null) return totals;
	for (const key of TOTAL_KEYS$2) {
		const raw = value[key];
		if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) totals[key] = raw;
	}
	return totals;
}
var StatsTracker = class {
	options;
	sessions = /* @__PURE__ */ new Map();
	carried = emptyTotals();
	constructor(options = {}) {
		this.options = options;
	}
	seed(totals) {
		this.carried = normalizeTotals(totals);
	}
	get(sessionId) {
		let stats = this.sessions.get(sessionId);
		if (!stats) {
			stats = {
				sessionId,
				lastPromptLength: 0,
				...emptyTotals()
			};
			this.sessions.set(sessionId, stats);
			this.trimSessions();
		}
		return stats;
	}
	trimSessions() {
		while (this.sessions.size > 512) {
			const oldest = this.sessions.keys().next().value;
			if (oldest === void 0) return;
			const stats = this.sessions.get(oldest);
			if (stats !== void 0) for (const key of TOTAL_KEYS$2) this.carried[key] += stats[key];
			this.sessions.delete(oldest);
		}
	}
	recordAssistant(sessionId, usage, promptLength) {
		const stats = this.get(sessionId);
		stats.heartbeats++;
		if (usage) {
			stats.inputTokens += usage.inputTokens;
			stats.outputTokens += usage.outputTokens;
			stats.cacheReadTokens += usage.cacheReadTokens ?? 0;
			stats.cacheWriteTokens += usage.cacheWriteTokens ?? 0;
			stats.reasoningTokens += usage.reasoningTokens ?? 0;
		}
		stats.lastPromptLength = promptLength;
		this.notify();
		return stats;
	}
	recordToolCall(sessionId) {
		const stats = this.get(sessionId);
		stats.toolCalls++;
		this.notify();
		return stats;
	}
	recordUserMessage(sessionId, promptLength, promptTokens) {
		const stats = this.get(sessionId);
		stats.userMessages++;
		stats.lastPromptLength = promptLength;
		stats.promptChars += promptLength;
		stats.promptTokens += promptTokens;
		this.notify();
		return stats;
	}
	recordThinking(sessionId, durationMs) {
		const stats = this.get(sessionId);
		if (durationMs > 0) {
			stats.thinkingMs += durationMs;
			this.notify();
		}
		return stats;
	}
	drain() {
		const totals = this.totals();
		this.sessions.clear();
		this.carried = emptyTotals();
		return totals;
	}
	totals() {
		const merged = { ...this.carried };
		for (const stats of this.sessions.values()) for (const key of TOTAL_KEYS$2) merged[key] += stats[key];
		return merged;
	}
	notify() {
		this.options.onChange?.(this.totals());
	}
};
//#endregion
//#region src/local-store/normalize.ts
function emptyStore() {
	return {
		version: 3,
		updatedAt: 0,
		stats: emptyTotals(),
		cloud: null,
		pending: {
			queue: [],
			failed: [],
			report: []
		}
	};
}
function normalizeCloud(value) {
	if (typeof value !== "object" || value === null) return null;
	const raw = value;
	const num = (key) => {
		const field = raw[key];
		return typeof field === "number" && Number.isFinite(field) && field >= 0 ? field : 0;
	};
	const syncedAt = num("syncedAt");
	if (syncedAt <= 0) return null;
	return {
		syncedAt,
		inputTokens: num("inputTokens"),
		cachedInputTokens: num("cachedInputTokens"),
		outputTokens: num("outputTokens"),
		promptChars: num("promptChars"),
		sessions: num("sessions"),
		promptEvents: num("promptEvents")
	};
}
function normalizeStore(value, onDrop) {
	if (typeof value !== "object" || value === null) return null;
	const raw = value;
	if (raw.version !== 3) return null;
	return {
		version: 3,
		updatedAt: typeof raw.updatedAt === "number" && Number.isFinite(raw.updatedAt) ? raw.updatedAt : 0,
		stats: normalizeTotals(raw.stats),
		cloud: normalizeCloud(raw.cloud),
		pending: normalizePendingState(raw.pending, onDrop)
	};
}
//#endregion
//#region src/storage/index.ts
function sleep(ms) {
	return new Promise((resolve) => {
		setTimeout(resolve, ms).unref?.();
	});
}
async function lockAge(lockPath) {
	try {
		const info = await stat(lockPath);
		return Date.now() - info.mtimeMs;
	} catch {
		return null;
	}
}
async function withFileLock(lockPath, options, run) {
	for (let attempt = 0; attempt <= options.retries; attempt++) {
		let handle;
		try {
			handle = await open(lockPath, "wx");
		} catch (error) {
			if (error.code !== "EEXIST") throw error;
			const age = await lockAge(lockPath);
			if (age !== null && age > options.ttlMs) {
				const content = await readFile(lockPath, "utf-8").catch(() => null);
				if (content !== null) {
					const claimPath = `${lockPath}.stale.${process.pid}.${randomUUID().slice(0, 8)}`;
					if (await rename(lockPath, claimPath).then(() => true, () => false)) {
						if (await readFile(claimPath, "utf-8").catch(() => null) === content) await unlink(claimPath).catch(() => {});
						else if (!await rename(claimPath, lockPath).then(() => true, () => false)) await unlink(claimPath).catch(() => {});
					}
				}
				continue;
			}
			if (attempt === options.retries) throw new Error("storage lock timeout");
			await sleep(options.backoffMs * (attempt + 1));
			continue;
		}
		const token = `${process.pid} ${Date.now()} ${randomUUID()}`;
		try {
			await handle.writeFile(token);
		} catch (error) {
			await handle.close().catch(() => {});
			await unlink(lockPath).catch(() => {});
			throw error;
		}
		await handle.close().catch(() => {});
		let released = false;
		let renewal = Promise.resolve();
		const renew = setInterval(() => {
			renewal = renewal.then(async () => {
				if (released) return;
				if (await readFile(lockPath, "utf-8").catch(() => null) !== token) return;
				await writeFile(lockPath, token);
			}).catch(() => {});
		}, options.renewMs);
		renew.unref?.();
		try {
			return await run();
		} finally {
			clearInterval(renew);
			released = true;
			await renewal.catch(() => {});
			if (await readFile(lockPath, "utf-8").catch(() => null) === token) await unlink(lockPath).catch(() => {});
		}
	}
	throw new Error("storage lock timeout");
}
async function writeFileAtomic(path, text, mode = 384) {
	const temp = `${path}.${process.pid}.${Date.now()}.${randomUUID().slice(0, 8)}.tmp`;
	try {
		const handle = await open(temp, "w", mode);
		try {
			await handle.writeFile(text, "utf-8");
			await handle.sync();
		} finally {
			await handle.close();
		}
		await rename(temp, path);
		await syncDirectory(dirname(path));
	} catch (error) {
		await unlink(temp).catch(() => {});
		throw error;
	}
}
async function syncDirectory(dir) {
	try {
		const handle = await open(dir, "r");
		try {
			await handle.sync();
		} finally {
			await handle.close();
		}
	} catch {}
}
async function cleanupStaleTempFiles(path) {
	const dir = dirname(path);
	const prefix = basename(path) + ".";
	let names;
	try {
		names = await readdir(dir);
	} catch {
		return 0;
	}
	let removed = 0;
	for (const name of names) {
		if (!name.startsWith(prefix) || !name.endsWith(".tmp")) continue;
		const temp = join(dir, name);
		try {
			const info = await stat(temp);
			if (Date.now() - info.mtimeMs < 216e5) continue;
			await unlink(temp);
			removed += 1;
		} catch {}
	}
	return removed;
}
async function fileMtime(path) {
	try {
		return (await stat(path)).mtimeMs;
	} catch {
		return null;
	}
}
async function readJsonFileState(path) {
	let text;
	try {
		text = await readFile(path, "utf-8");
	} catch (error) {
		return { state: error.code === "ENOENT" ? "missing" : "unreadable" };
	}
	try {
		return {
			state: "ok",
			value: JSON.parse(text.charCodeAt(0) === 65279 ? text.slice(1) : text)
		};
	} catch {
		return { state: "corrupt" };
	}
}
async function archiveFileWithPath(path, tag) {
	const archived = `${path}.${tag}.${(/* @__PURE__ */ new Date()).toISOString().replace(/[:.]/g, "-")}.bak`;
	try {
		await rename(path, archived);
		return archived;
	} catch {
		return null;
	}
}
async function archiveFile(path, tag) {
	return await archiveFileWithPath(path, tag) !== null;
}
//#endregion
//#region src/migrate/index.ts
const TOTAL_KEYS$1 = [
	"heartbeats",
	"toolCalls",
	"userMessages",
	"inputTokens",
	"outputTokens",
	"cacheReadTokens",
	"cacheWriteTokens",
	"reasoningTokens",
	"promptChars",
	"promptTokens",
	"thinkingMs"
];
function numberOr(value, fallback = 0) {
	return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : fallback;
}
function pickLegacyByType(raw, type) {
	const entries = (Array.isArray(raw.credentials) ? raw.credentials : []).filter((item) => typeof item === "object" && item !== null).map((item) => ({
		record: item,
		type: item.type,
		secret: typeof item.secret === "string" ? item.secret : "",
		updatedAt: numberOr(item.lastUsedAt)
	}));
	const activeId = typeof raw.activeCredentialId === "string" ? raw.activeCredentialId : void 0;
	const active = entries.find((entry) => entry.record.id === activeId) ?? entries[entries.length - 1];
	const chosen = active?.type === type ? active : entries.find((entry) => entry.type === type);
	const chosenShape = chosen === void 0 ? void 0 : detectCredentialType(chosen.secret);
	if (chosen && chosen.secret !== "" && chosenShape?.ok === true && chosenShape.type === type) {
		const userId = typeof chosen.record.userId === "string" && chosen.record.userId !== "" ? chosen.record.userId : void 0;
		const username = typeof chosen.record.username === "string" && chosen.record.username !== "" ? chosen.record.username : void 0;
		return {
			secret: chosen.secret.trim(),
			updatedAt: chosen.updatedAt,
			...userId === void 0 ? {} : { userId },
			...username === void 0 ? {} : { username }
		};
	}
	const singleField = type === "oauth" ? raw.oauthToken : raw.apiKey;
	const single = typeof singleField === "string" ? singleField.trim() : "";
	if (single === "") return void 0;
	const detection = detectCredentialType(single);
	if (!detection.ok || detection.type !== type) return void 0;
	return {
		secret: single.trim(),
		updatedAt: 0
	};
}
function migrateV3Config(record) {
	if (record.version !== 3) return null;
	const raw = typeof record.credential === "object" && record.credential !== null ? record.credential : {};
	const secret = typeof raw.secret === "string" ? raw.secret.trim() : "";
	const updatedAt = numberOr(raw.updatedAt, numberOr(record.credentialUpdatedAt, Date.now()));
	return {
		version: 4,
		settings: normalizeSettings(record.settings) ?? {},
		...secret === "" ? {} : { readCredential: {
			secret,
			type: "oauth",
			updatedAt
		} },
		...secret === "" ? {} : { readCredentialUpdatedAt: updatedAt },
		writeCredentialUpdatedAt: 0,
		...typeof record.settingsUpdatedAt === "number" ? { settingsUpdatedAt: numberOr(record.settingsUpdatedAt, 0) } : {},
		...typeof record.userId === "string" && record.userId !== "" ? { userId: record.userId } : {},
		...typeof record.username === "string" && record.username !== "" ? { username: record.username } : {},
		...typeof record.accountUpdatedAt === "number" ? { accountUpdatedAt: numberOr(record.accountUpdatedAt, 0) } : {}
	};
}
function migrateStoredConfig(raw) {
	if (typeof raw !== "object" || raw === null) return null;
	const record = raw;
	const v3 = migrateV3Config(record);
	if (v3 !== null) return v3;
	if (!(Array.isArray(record.credentials) || typeof record.oauthToken === "string" || typeof record.apiKey === "string")) return null;
	const settings = normalizeSettings(record.settings) ?? {};
	const now = Date.now();
	const read = pickLegacyByType(record, "oauth");
	const write = pickLegacyByType(record, "api_key");
	const readAt = read === void 0 ? 0 : read.updatedAt || now;
	const writeAt = write === void 0 ? 0 : write.updatedAt || now;
	return {
		version: 4,
		settings,
		...read === void 0 ? {} : { readCredential: {
			secret: read.secret,
			type: "oauth",
			updatedAt: readAt
		} },
		readCredentialUpdatedAt: readAt,
		...write === void 0 ? {} : { writeCredential: {
			secret: write.secret,
			type: "api_key",
			updatedAt: writeAt
		} },
		writeCredentialUpdatedAt: writeAt,
		settingsUpdatedAt: numberOr(record.settingsUpdatedAt, now),
		...typeof record.userId === "string" && record.userId !== "" ? { userId: record.userId } : read?.userId === void 0 ? {} : { userId: read.userId },
		...typeof record.username === "string" && record.username !== "" ? { username: record.username } : read?.username === void 0 ? {} : { username: read.username },
		accountUpdatedAt: numberOr(record.settingsUpdatedAt, now)
	};
}
function dedupeBy(items, keyOf, limit) {
	const map = /* @__PURE__ */ new Map();
	for (const item of items) map.set(keyOf(item), item);
	return [...map.values()].slice(-limit);
}
function mergeQueue(items, limit) {
	const map = /* @__PURE__ */ new Map();
	for (const item of items) {
		const key = heartbeatMergeKeyOf(item);
		const existing = map.get(key);
		map.set(key, existing === void 0 ? item : mergeSameIdentity(existing, item));
	}
	return [...map.values()].slice(-limit);
}
function migrateStoreFile(raw) {
	if (typeof raw !== "object" || raw === null) return null;
	const record = raw;
	const version = record.version;
	if (version !== void 0 && version !== 2) return null;
	const buckets = record.buckets;
	if (typeof buckets !== "object" || buckets === null) return null;
	const tombstones = typeof record.tombstones === "object" && record.tombstones !== null ? record.tombstones : {};
	const stats = emptyTotals();
	const queue = [];
	const report = [];
	let cloud = null;
	let updatedAt = 0;
	for (const [key, bucket] of Object.entries(buckets)) {
		if (typeof bucket !== "object" || bucket === null) continue;
		const item = bucket;
		const bucketUpdatedAt = numberOr(item.updatedAt);
		if (numberOr(tombstones[key]) > bucketUpdatedAt) continue;
		updatedAt = Math.max(updatedAt, bucketUpdatedAt);
		const totals = normalizeTotals(item.stats);
		for (const key of TOTAL_KEYS$1) stats[key] += totals[key];
		const bucketCloud = normalizeCloud(item.cloud);
		if (bucketCloud !== null && (cloud === null || bucketCloud.syncedAt > cloud.syncedAt)) cloud = bucketCloud;
		const pending = normalizePendingState(item.pending);
		queue.push(...pending.queue);
		report.push(...pending.report.filter((entry) => entry.kind === "batch"));
	}
	return {
		version: 3,
		updatedAt,
		stats,
		cloud,
		pending: {
			queue: mergeQueue(queue, PENDING_QUEUE_LIMIT),
			failed: [],
			report: dedupeBy(report, (entry) => entry.id, 50)
		}
	};
}
async function loadLegacySnapshots(dir) {
	let store = null;
	const readJson = async (name) => {
		try {
			return JSON.parse(await readFile(join(dir, name), "utf-8"));
		} catch {
			return;
		}
	};
	const stats = normalizeTotals(await readJson(LEGACY_STATS_FILE_NAME));
	const normalized = normalizePendingState(await readJson(LEGACY_HEARTBEAT_FILE_NAME));
	const pending = {
		queue: normalized.queue,
		failed: [],
		report: normalized.report.filter((entry) => entry.kind === "batch")
	};
	const hasStats = TOTAL_KEYS$1.some((key) => stats[key] > 0);
	const hasPending = pending.queue.length + pending.failed.length + pending.report.length > 0;
	if (!hasStats && !hasPending) return null;
	store = {
		...emptyStore(),
		stats,
		pending,
		updatedAt: Date.now()
	};
	return store;
}
async function archiveLegacySnapshots(dir) {
	let archived = false;
	for (const name of [LEGACY_STATS_FILE_NAME, LEGACY_HEARTBEAT_FILE_NAME]) {
		try {
			await access(join(dir, name));
		} catch {
			continue;
		}
		if (await archiveFile(join(dir, name), "legacy")) archived = true;
	}
	return archived;
}
//#endregion
//#region src/config-manager/index.ts
const LOCK_OPTIONS$1 = {
	ttlMs: STORAGE_LOCK_TTL_MS,
	retries: 10,
	backoffMs: 50,
	renewMs: STORAGE_LOCK_RENEW_MS
};
function dshHome() {
	const fromEnv = process.env[ENV_DSH_HOME]?.trim();
	if (fromEnv) return fromEnv;
	return join(homedir() || process.cwd(), ".dsh");
}
function resolveConfigDir() {
	return process.env["WAKATIME_CONFIG_DIR"]?.trim() || join(dshHome(), "plugins", "wakatime");
}
function configPath() {
	return join(resolveConfigDir(), CONFIG_FILE_NAME);
}
function legacyArchiveLabel(value) {
	return (typeof value === "object" && value !== null ? value.version : void 0) === 3 ? "v3" : "v2";
}
function isFutureConfigVersion(value) {
	const version = typeof value === "object" && value !== null ? value.version : void 0;
	return typeof version === "number" && version > 4;
}
var ConfigManagerImpl = class {
	writeQueue = Promise.resolve();
	constructor(onError) {
		this.onError = onError;
	}
	lastKnown = null;
	mtime = null;
	onError;
	readOnly = false;
	unreadable = false;
	isReadOnly() {
		return this.readOnly;
	}
	isUnreadable() {
		return this.unreadable;
	}
	async load() {
		const path = configPath();
		await cleanupStaleTempFiles(path);
		const file = await readJsonFileState(path);
		if (isFutureConfigVersion(file.value)) {
			this.readOnly = true;
			this.onError?.("[wakatime] config file structure version is newer than this plugin supports, running read-only");
			this.lastKnown = null;
			this.mtime = await fileMtime(path);
			return null;
		}
		if (file.state === "unreadable") {
			this.unreadable = true;
			this.lastKnown = null;
			this.mtime = null;
			this.onError?.("[wakatime] config file is not readable, will retry on next read");
			return null;
		}
		this.unreadable = false;
		const current = normalizeStoredConfig(file.value);
		this.readOnly = false;
		if (current === null) {
			const migrated = migrateStoredConfig(file.value);
			if (migrated !== null) return this.save(migrated);
		}
		this.lastKnown = current;
		this.mtime = await fileMtime(path);
		return current;
	}
	save(config) {
		const task = this.writeQueue.then(async () => {
			const dir = resolveConfigDir();
			const path = configPath();
			await mkdir(dir, {
				recursive: true,
				mode: 448
			});
			const merged = await withFileLock(join(dir, CONFIG_LOCK_FILE_NAME), LOCK_OPTIONS$1, async () => {
				const file = await readJsonFileState(path);
				if (file.state === "unreadable") throw new Error("config file is not readable");
				if (isFutureConfigVersion(file.value)) {
					if (!this.readOnly) this.onError?.("[wakatime] config file structure version is newer than this plugin supports, running read-only");
					this.readOnly = true;
					throw new ConfigReadOnlyError();
				}
				this.readOnly = false;
				let disk = normalizeStoredConfig(file.value);
				let archivedPath = null;
				if (disk === null) {
					const migrated = migrateStoredConfig(file.value);
					if (migrated !== null) {
						archivedPath = await archiveFileWithPath(path, legacyArchiveLabel(file.value));
						if (archivedPath === null) throw new Error("failed to archive legacy config file");
						disk = migrated;
					} else if (file.state !== "missing") {
						archivedPath = await archiveFileWithPath(path, "corrupt");
						if (archivedPath === null) throw new Error("failed to archive unreadable config file");
						disk = null;
					}
				}
				const result = mergeConfig(disk ?? this.lastKnown, config);
				try {
					await writeFileAtomic(path, JSON.stringify(result, null, 2));
				} catch (error) {
					if (archivedPath !== null) await rename(archivedPath, path).catch(() => {});
					throw error;
				}
				this.lastKnown = result;
				this.mtime = await fileMtime(path);
				return result;
			});
			await hardenPathPermissions(dir, path);
			return merged;
		});
		this.writeQueue = task.catch(() => {});
		return task.catch((error) => {
			this.onError?.("[wakatime] failed to persist config file: " + String(error));
			throw error;
		});
	}
	async refresh() {
		const path = configPath();
		const mtime = await fileMtime(path);
		if (mtime === null) {
			if (this.readOnly) this.readOnly = false;
			this.mtime = null;
			this.lastKnown = null;
			return null;
		}
		if (mtime === this.mtime) return null;
		const file = await readJsonFileState(path);
		if (file.state === "unreadable") {
			this.unreadable = true;
			return null;
		}
		this.unreadable = false;
		if (isFutureConfigVersion(file.value)) {
			if (!this.readOnly) this.onError?.("[wakatime] config file structure version is newer than this plugin supports, running read-only");
			this.readOnly = true;
			this.lastKnown = null;
			this.mtime = mtime;
			return null;
		}
		const disk = normalizeStoredConfig(file.value) ?? migrateStoredConfig(file.value);
		if (disk !== null) this.readOnly = false;
		this.mtime = mtime;
		if (!disk) return null;
		const merged = this.lastKnown === null ? disk : mergeConfig(disk, this.lastKnown);
		this.lastKnown = merged;
		return merged;
	}
};
async function hardenPathPermissions(dir, path) {
	if (process.platform === "win32") return;
	try {
		await chmod(dir, 448);
		await chmod(path, 384);
	} catch {}
}
//#endregion
//#region src/local-store/merge.ts
const TOTAL_KEYS = [
	"heartbeats",
	"toolCalls",
	"userMessages",
	"inputTokens",
	"outputTokens",
	"cacheReadTokens",
	"cacheWriteTokens",
	"reasoningTokens",
	"promptChars",
	"promptTokens",
	"thinkingMs"
];
function mergeList(disk, memory, baseline, keyOf, options = {}) {
	const { limit, compress, onDrop, merge } = options;
	const liveByKey = /* @__PURE__ */ new Map();
	for (const item of memory) {
		const key = keyOf(item);
		const existing = liveByKey.get(key);
		liveByKey.set(key, existing === void 0 || merge === void 0 ? item : merge(existing, item));
	}
	const diskByKey = /* @__PURE__ */ new Map();
	for (const item of disk) {
		const key = keyOf(item);
		const existing = diskByKey.get(key);
		if (existing === void 0) diskByKey.set(key, item);
		else if (merge !== void 0) diskByKey.set(key, merge(existing, item));
	}
	const baseKeys = new Set(baseline.map(keyOf));
	const removed = new Set([...baseKeys].filter((key) => !liveByKey.has(key)));
	const known = /* @__PURE__ */ new Set();
	let result = [];
	for (const [key, item] of diskByKey) {
		if (removed.has(key)) continue;
		result.push(liveByKey.get(key) ?? item);
		known.add(key);
	}
	for (const item of memory) {
		const key = keyOf(item);
		if (known.has(key)) continue;
		result.push(item);
		known.add(key);
	}
	if (limit === void 0 || result.length <= limit) return result;
	if (compress !== void 0) result = compress(result);
	if (result.length <= limit) return result;
	onDrop?.(result.length - limit);
	return result.slice(-limit);
}
function mergeStats(disk, memory, baseline) {
	const totals = {};
	for (const key of TOTAL_KEYS) {
		const diskValue = disk?.[key] ?? 0;
		const delta = (memory?.[key] ?? 0) - (baseline?.[key] ?? 0);
		totals[key] = Math.max(0, diskValue + Math.max(0, delta));
	}
	return totals;
}
function mergeCloud(disk, memory, baseline) {
	if (!memory) {
		if (baseline) return null;
		return disk;
	}
	if (!disk) return memory;
	return memory.syncedAt >= disk.syncedAt ? memory : disk;
}
function mergeStore(disk, memory, baseline, onDrop) {
	const queueDrop = (count) => onDrop?.("queue", count);
	const failedDrop = (count) => onDrop?.("failed", count);
	const reportDrop = (count) => onDrop?.("report", count);
	const reportMerged = mergeList(disk.pending.report, memory.pending.report, baseline.pending.report, (item) => item.id);
	const report = trimReportLog(reportMerged);
	if (report.length < reportMerged.length) reportDrop(reportMerged.length - report.length);
	return {
		version: 3,
		updatedAt: Math.max(disk.updatedAt, memory.updatedAt),
		stats: mergeStats(disk.stats, memory.stats, baseline.stats),
		cloud: mergeCloud(disk.cloud, memory.cloud, baseline.cloud),
		pending: {
			queue: mergeList(disk.pending.queue, memory.pending.queue, baseline.pending.queue, heartbeatMergeKeyOf, {
				limit: PENDING_QUEUE_LIMIT,
				compress: (items) => compressPendingQueue(items, PENDING_QUEUE_LIMIT).queue,
				onDrop: queueDrop,
				merge: mergeSameIdentity
			}),
			failed: mergeList(disk.pending.failed, memory.pending.failed, baseline.pending.failed, (item) => item.id, {
				limit: 500,
				onDrop: failedDrop
			}),
			report
		}
	};
}
//#endregion
//#region src/local-store/resolve.ts
function mergeWithCloud(local, cloud) {
	const totals = { ...local };
	totals.inputTokens = Math.max(local.inputTokens, cloud?.inputTokens ?? 0);
	totals.cacheReadTokens = Math.max(local.cacheReadTokens, cloud?.cachedInputTokens ?? 0);
	totals.outputTokens = Math.max(local.outputTokens, cloud?.outputTokens ?? 0);
	totals.promptChars = Math.max(local.promptChars, cloud?.promptChars ?? 0);
	return totals;
}
function resolveStatsView(file) {
	return {
		aggregate: {
			sessionId: "local",
			lastPromptLength: 0,
			...mergeWithCloud(file.stats, file.cloud)
		},
		cloud: file.cloud
	};
}
//#endregion
//#region src/local-store/index.ts
const LOCK_OPTIONS = {
	ttlMs: STORAGE_LOCK_TTL_MS,
	retries: 10,
	backoffMs: 50,
	renewMs: STORAGE_LOCK_RENEW_MS
};
function cloneStore(file) {
	return JSON.parse(JSON.stringify(file));
}
function isFutureVersion(value) {
	const version = typeof value === "object" && value !== null ? value.version : void 0;
	return typeof version === "number" && Number.isFinite(version) && version > 3;
}
var LocalStore = class {
	options;
	ready = false;
	timer;
	data = emptyStore();
	baseline = emptyStore();
	mtime = null;
	writeBlocked = false;
	blockedTransient = false;
	futureVersion = false;
	legacy = null;
	migrating;
	diskView = emptyStore();
	cloudCleared = false;
	ioChain = Promise.resolve();
	persistRetryDelay = 0;
	constructor(options = {}) {
		this.options = options;
	}
	async load() {
		const path = this.path();
		const file = await readJsonFileState(path);
		const removedTemps = await cleanupStaleTempFiles(path);
		if (removedTemps > 0) this.options.logger?.warn?.(`[wakatime] removed ${removedTemps} stale temp files from data directory`);
		let data = normalizeStore(file.value, (scope, count) => {
			this.options.logger?.warn?.(`[wakatime] data file ${scope} over limit on load, ${count} entries dropped`);
		});
		let needsRewrite = false;
		let futureView = null;
		const futureVersion = isFutureVersion(file.value);
		if (data === null && futureVersion) {
			this.writeBlocked = true;
			this.futureVersion = true;
			try {
				futureView = normalizeStore({
					...file.value,
					version: 3
				});
			} catch {}
			this.options.logger?.warn?.(`[wakatime] data file version is newer than supported 3, persistence disabled this run`);
		}
		if (data === null && !futureVersion) {
			const store1 = migrateStoreFile(file.value);
			const snapshots = store1 === null ? await loadLegacySnapshots(resolveConfigDir()) : null;
			if (store1 !== null || snapshots !== null) {
				this.legacy = store1 !== null ? "store" : "snapshots";
				this.writeBlocked = true;
				this.options.logger?.warn?.(`[wakatime] legacy ${this.legacy} data detected, persistence disabled until migration is confirmed in the Web UI`);
			} else if (file.state === "unreadable") {
				this.writeBlocked = true;
				this.blockedTransient = true;
				this.options.logger?.warn?.("[wakatime] data file is not readable, persistence disabled this run");
			} else if (file.state !== "missing") {
				this.options.logger?.warn?.("[wakatime] data file not recognized, will be archived and recreated");
				needsRewrite = true;
			}
			data = emptyStore();
		}
		if (data === null) data = emptyStore();
		this.data = data;
		this.baseline = cloneStore(data);
		this.diskView = futureView ?? cloneStore(data);
		this.mtime = await fileMtime(path);
		this.ready = true;
		if (needsRewrite) {
			await this.flush();
			return;
		}
		this.scheduleSave();
	}
	async reloadIfChanged() {
		return this.serialize(() => this.reloadOnce());
	}
	async reloadOnce() {
		const path = this.path();
		const mtime = await fileMtime(path);
		if (mtime === null) {
			if (this.mtime !== null) {
				this.writeBlocked = false;
				this.blockedTransient = false;
				this.legacy = null;
				this.futureVersion = false;
				this.mtime = null;
				this.scheduleSave();
			}
			return false;
		}
		if (mtime === this.mtime) return false;
		const file = await readJsonFileState(path);
		if (file.state === "unreadable") return false;
		this.mtime = mtime;
		if (isFutureVersion(file.value)) {
			if (!this.writeBlocked) this.options.logger?.warn?.("[wakatime] data file is newer than supported, persistence disabled");
			this.writeBlocked = true;
			this.futureVersion = true;
			return false;
		}
		this.futureVersion = false;
		const disk = normalizeStore(file.value);
		if (disk === null) {
			if (migrateStoreFile(file.value) !== null || await loadLegacySnapshots(resolveConfigDir()) !== null) {
				this.legacy = migrateStoreFile(file.value) !== null ? "store" : "snapshots";
				this.writeBlocked = true;
			}
			return false;
		}
		this.diskView = disk;
		this.writeBlocked = false;
		this.blockedTransient = false;
		this.legacy = null;
		this.scheduleSave();
		return true;
	}
	snapshot() {
		return this.view();
	}
	stats() {
		return this.view().stats;
	}
	pending() {
		return this.view().pending;
	}
	view() {
		const merged = mergeStore(this.diskView, this.data, this.baseline);
		if (this.cloudCleared) merged.cloud = null;
		return merged;
	}
	setStats(totals) {
		this.data.stats = totals;
		this.touch();
	}
	setCloud(cloud) {
		this.data.cloud = cloud;
		this.cloudCleared = cloud === null;
		this.touch();
	}
	setPending(pending) {
		this.data.pending = pending;
		this.touch();
	}
	save() {
		this.scheduleSave();
	}
	legacyStatus() {
		return this.legacy;
	}
	canRestorePending() {
		return this.legacy === null && !this.futureVersion;
	}
	isWriteBlocked() {
		return this.writeBlocked;
	}
	async migrateLegacy() {
		if (this.legacy === null) return null;
		if (this.migrating !== void 0) return this.migrating;
		const task = this.runMigration();
		this.migrating = task;
		try {
			return await task;
		} finally {
			this.migrating = void 0;
		}
	}
	async runMigration() {
		const dir = resolveConfigDir();
		const path = this.path();
		try {
			await mkdir(dir, {
				recursive: true,
				mode: 448
			});
			const result = await withFileLock(join(dir, BUCKET_LOCK_FILE_NAME), LOCK_OPTIONS, async () => {
				const file = await readJsonFileState(path);
				if (file.state === "unreadable") {
					this.options.logger?.warn?.("[wakatime] data file is not readable, migration aborted");
					return null;
				}
				if (isFutureVersion(file.value)) {
					this.writeBlocked = true;
					this.options.logger?.warn?.("[wakatime] data file is newer than supported, migration aborted");
					return null;
				}
				const current = normalizeStore(file.value);
				const converted = current === null ? migrateStoreFile(file.value) : null;
				const fromSnapshots = current === null && converted === null;
				const legacy = current ?? converted ?? await loadLegacySnapshots(dir);
				if (legacy === null) {
					this.options.logger?.warn?.("[wakatime] no legacy data found, nothing to migrate");
					return null;
				}
				const merged = mergeStore(legacy, this.data, this.baseline);
				let archivedPath = null;
				if (current === null && file.state !== "missing") {
					archivedPath = await archiveFileWithPath(path, converted === null ? "unknown" : "v2");
					if (archivedPath === null) {
						this.options.logger?.warn?.("[wakatime] failed to archive existing data file, migration aborted");
						return null;
					}
				}
				try {
					await writeFileAtomic(path, JSON.stringify(merged, null, 2));
				} catch (error) {
					if (archivedPath !== null) {
						if (!await rename(archivedPath, path).then(() => true, () => false)) this.options.logger?.warn?.("[wakatime] failed to restore archived data file, original bytes remain in the .bak file");
					}
					throw error;
				}
				if (fromSnapshots) await archiveLegacySnapshots(dir);
				this.data = merged;
				this.baseline = cloneStore(this.data);
				this.diskView = merged;
				this.mtime = await fileMtime(path);
				this.legacy = null;
				this.writeBlocked = false;
				this.blockedTransient = false;
				this.options.logger?.warn?.(`[wakatime] legacy data migrated (${merged.stats.heartbeats} heartbeats, ${merged.pending.queue.length} queued)`);
				return legacy;
			});
			await hardenPathPermissions(dir, path);
			return result;
		} catch (error) {
			const reason = error instanceof Error ? error.message : String(error);
			this.options.logger?.warn?.(`[wakatime] failed to migrate legacy data: ${reason}`);
			return null;
		}
	}
	async flush() {
		if (this.timer !== void 0) {
			clearTimeout(this.timer);
			this.timer = void 0;
		}
		return this.serialize(() => this.flushOnce());
	}
	async flushOnce() {
		if (!this.ready) return false;
		if (this.legacy !== null) return false;
		if (this.futureVersion) {
			const mtime = await fileMtime(this.path());
			if (mtime === null || mtime !== this.mtime) {
				await this.reloadOnce();
				if (this.futureVersion) return false;
			} else return false;
		}
		const dir = resolveConfigDir();
		const path = this.path();
		try {
			await mkdir(dir, {
				recursive: true,
				mode: 448
			});
			const written = await withFileLock(join(dir, BUCKET_LOCK_FILE_NAME), LOCK_OPTIONS, async () => {
				const file = await readJsonFileState(path);
				if (file.state === "unreadable") {
					this.writeBlocked = true;
					this.blockedTransient = true;
					this.options.logger?.warn?.("[wakatime] data file is not readable, skip writing");
					this.schedulePersistRetry();
					return false;
				}
				if (isFutureVersion(file.value)) {
					this.writeBlocked = true;
					this.options.logger?.warn?.("[wakatime] data file is newer than supported, skip writing");
					return false;
				}
				this.writeBlocked = false;
				this.blockedTransient = false;
				let disk = normalizeStore(file.value);
				let archivedPath = null;
				if (disk === null) {
					if (migrateStoreFile(file.value) !== null) {
						this.legacy = "store";
						this.writeBlocked = true;
						this.options.logger?.warn?.("[wakatime] legacy data file found, writing skipped until migration is confirmed");
						return false;
					}
					if (file.state === "missing") disk = emptyStore();
					else {
						const tag = file.state === "corrupt" ? "corrupt" : "unknown";
						archivedPath = await archiveFileWithPath(path, tag);
						if (archivedPath === null) {
							this.writeBlocked = true;
							this.blockedTransient = true;
							this.schedulePersistRetry();
							this.options.logger?.warn?.(`[wakatime] failed to archive unrecognized data file as *.${tag}.*.bak, skip writing`);
							return false;
						}
						this.options.logger?.warn?.(`[wakatime] data file archived as *.${tag}.*.bak, recreating`);
						disk = emptyStore();
					}
				}
				const snapshot = cloneStore(this.data);
				const merged = mergeStore(disk, snapshot, this.baseline, (scope, count) => {
					this.options.logger?.warn?.(`[wakatime] data file ${scope} overflow, ${count} entries dropped`);
				});
				if (this.cloudCleared) merged.cloud = null;
				try {
					await writeFileAtomic(path, JSON.stringify(merged, null, 2));
				} catch (error) {
					if (archivedPath !== null) {
						if (!await rename(archivedPath, path).then(() => true, () => false)) this.options.logger?.warn?.("[wakatime] failed to restore archived data file, original bytes remain in the .bak file");
					}
					throw error;
				}
				this.baseline = snapshot;
				this.diskView = merged;
				this.cloudCleared = false;
				this.persistRetryDelay = 0;
				this.mtime = await fileMtime(path);
				return true;
			});
			await hardenPathPermissions(dir, path);
			return written;
		} catch (error) {
			const reason = error instanceof Error ? error.message : String(error);
			this.options.logger?.warn?.(`[wakatime] failed to persist data file: ${reason}`);
			this.schedulePersistRetry();
			return false;
		}
	}
	schedulePersistRetry() {
		this.persistRetryDelay = this.persistRetryDelay === 0 ? PERSIST_RETRY_BASE_MS : Math.min(this.persistRetryDelay * 2, PERSIST_RETRY_MAX_MS);
		if (this.timer !== void 0) return;
		if (this.legacy !== null || this.writeBlocked && !this.blockedTransient) return;
		this.timer = setTimeout(() => {
			this.flush();
		}, this.persistRetryDelay);
		this.timer.unref?.();
	}
	serialize(task) {
		const run = this.ioChain.then(task, task);
		this.ioChain = run.catch(() => {});
		return run;
	}
	touch() {
		this.data.updatedAt = Date.now();
		this.scheduleSave();
	}
	scheduleSave() {
		if (!this.ready) return;
		if (this.legacy !== null) return;
		if (this.timer !== void 0) return;
		this.timer = setTimeout(() => {
			this.flush();
		}, BUCKET_SAVE_DEBOUNCE_MS);
		this.timer.unref?.();
	}
	path() {
		return join(resolveConfigDir(), BUCKET_FILE_NAME);
	}
};
//#endregion
//#region src/project/index.ts
var ProjectDetector = class {
	defaultCwd;
	locations = /* @__PURE__ */ new Map();
	branches = /* @__PURE__ */ new Map();
	constructor(cwd = process.cwd()) {
		this.defaultCwd = cwd;
	}
	project(cwd) {
		const dir = cwd ?? this.defaultCwd;
		const location = this.locate(dir);
		return basename(location?.root ?? dir) || "unknown";
	}
	branch(cwd) {
		const location = this.locate(cwd ?? this.defaultCwd);
		if (!location) return void 0;
		const cached = this.branches.get(location.headPath);
		const now = Date.now();
		if (cached && now - cached.at < 5e3) return cached.value;
		const value = readBranch(location.headPath);
		this.branches.set(location.headPath, {
			value,
			at: now
		});
		this.trimCache(this.branches);
		return value;
	}
	detect(cwd) {
		return {
			project: this.project(cwd),
			branch: this.branch(cwd)
		};
	}
	locate(cwd) {
		const cached = this.locations.get(cwd);
		const now = Date.now();
		if (cached !== void 0 && (cached.location !== null || now - cached.at < 6e4)) return cached.location;
		const location = resolveGitLocation(cwd);
		this.locations.set(cwd, {
			location,
			at: now
		});
		this.trimCache(this.locations);
		return location;
	}
	trimCache(map) {
		while (map.size > 256) {
			const oldest = map.keys().next().value;
			if (oldest === void 0) return;
			map.delete(oldest);
		}
	}
};
function resolveGitLocation(cwd) {
	let dir = resolve(cwd);
	for (let depth = 0; depth < 64; depth++) {
		const marker = join(dir, GIT_DIR_NAME);
		if (existsSync(marker)) {
			const gitDir = resolveGitDir(marker);
			const headPath = gitDir === null ? null : resolveHeadPath(gitDir);
			if (headPath !== null) return {
				root: dir,
				headPath
			};
		}
		const parent = dirname(dir);
		if (parent === dir) break;
		dir = parent;
	}
	return null;
}
function resolveGitDir(marker) {
	try {
		if (statSync(marker).isDirectory()) return marker;
		const text = readFileSync(marker, "utf-8");
		const target = /^gitdir:[ \t]*(.+)$/m.exec(text)?.[1].trim();
		if (!target) return null;
		return isAbsolute(target) ? target : resolve(dirname(marker), target);
	} catch {
		return null;
	}
}
function resolveHeadPath(gitDir) {
	try {
		const own = join(gitDir, "HEAD");
		if (existsSync(own)) return own;
		const commonDirFile = join(gitDir, "commondir");
		if (!existsSync(commonDirFile)) return null;
		const target = readFileSync(commonDirFile, "utf-8").trim();
		if (!target) return null;
		const commonDir = isAbsolute(target) ? target : resolve(gitDir, target);
		const head = join(commonDir, "HEAD");
		return existsSync(head) ? head : null;
	} catch {
		return null;
	}
}
function readBranch(headPath) {
	try {
		const head = readFileSync(headPath, "utf-8").trim();
		const matched = /^ref: refs\/heads\/(.+)$/.exec(head);
		return matched ? matched[1] : void 0;
	} catch {
		return;
	}
}
//#endregion
//#region src/runtime-config.ts
const BOOLEAN_KEYS = [
	"enabled",
	"reportEnabled",
	"includeTokens",
	"includePrompts",
	"debug",
	"tableBorders"
];
const ENUM_VALUES = { digitGrouping: ["thousand", "myriad"] };
function validateConfigPatch(patch) {
	for (const key of BOOLEAN_KEYS) {
		const value = patch[key];
		if (value !== void 0 && typeof value !== "boolean") return key;
	}
	const interval = patch.reportInterval;
	if (interval !== void 0 && (!Number.isInteger(interval) || interval < 1 || interval > 3600)) return "reportInterval";
	for (const [key, allowed] of Object.entries(ENUM_VALUES)) {
		const value = patch[key];
		if (value !== void 0 && !allowed.includes(String(value))) return String(key);
	}
	return null;
}
var RuntimeConfig = class {
	configManager;
	current;
	listeners = /* @__PURE__ */ new Set();
	writeChain = Promise.resolve();
	updatedKeys = /* @__PURE__ */ new Set();
	constructor(initial, configManager) {
		this.configManager = configManager;
		this.current = { ...initial };
	}
	get() {
		return this.current;
	}
	update(patch) {
		for (const key of Object.keys(patch)) this.updatedKeys.add(key);
		const run = this.writeChain.then(async () => {
			const next = {
				...this.current,
				...patch
			};
			await this.persist(patch);
			this.current = next;
			this.notify();
		});
		this.writeChain = run.then(() => void 0, () => void 0);
		return run.then(() => this.current);
	}
	mergeStored(settings) {
		const run = this.writeChain.then(async () => {
			if (!settings) return;
			const patch = {};
			for (const key of Object.keys(settings)) {
				const value = settings[key];
				if (value !== void 0) patch[key] = value;
			}
			for (;;) {
				const invalid = validateConfigPatch(patch);
				if (invalid === null) break;
				delete patch[invalid];
			}
			const stored = patch;
			if (stored.locale !== void 0 && (typeof stored.locale !== "string" || !SUPPORTED_LANGUAGES.includes(stored.locale))) delete stored.locale;
			for (const key of this.updatedKeys) delete patch[key];
			if (Object.keys(patch).length === 0) return;
			this.current = {
				...this.current,
				...patch
			};
			this.notify();
		});
		this.writeChain = run.then(() => void 0, () => void 0);
		return run;
	}
	onChange(listener) {
		this.listeners.add(listener);
		return () => {
			this.listeners.delete(listener);
		};
	}
	async persist(patch) {
		const stored = await this.configManager.load();
		const settings = { ...stored?.settings ?? {} };
		for (const key of Object.keys(patch)) {
			const value = patch[key];
			if (value !== void 0) settings[key] = value;
		}
		await this.configManager.save({
			...stored ?? {
				version: 4,
				settings
			},
			version: 4,
			settings,
			settingsUpdatedAt: Date.now()
		});
	}
	notify() {
		for (const listener of [...this.listeners]) listener(this.current);
	}
};
//#endregion
//#region src/sync/index.ts
var CloudSync = class {
	http;
	auth;
	logger;
	cache;
	failure;
	constructor(http, auth, logger) {
		this.http = http;
		this.auth = auth;
		this.logger = logger;
	}
	lastFailure() {
		return this.failure;
	}
	reset() {
		this.cache = void 0;
	}
	async sync(options = {}) {
		let header;
		let secret;
		try {
			header = await this.auth.getReadAuthHeader();
			secret = await this.auth.getReadSecret() ?? "";
		} catch (error) {
			this.failure = error instanceof NotAuthenticatedError ? "unconfigured" : "rejected";
			return null;
		}
		if (!secret) {
			this.failure = "unconfigured";
			return null;
		}
		const cached = this.cache;
		if (cached !== void 0 && cached.secret === secret && options.force !== true && Date.now() - cached.summary.syncedAt < 3e5) return cached.summary;
		try {
			const data = await this.http.request(`${SUMMARIES_PATH}?range=${CLOUD_SUMMARY_RANGE}`, {
				method: "GET",
				auth: header,
				maxRetries: 1
			});
			if (typeof data !== "object" || data === null || !Array.isArray(data.data)) {
				this.failure = "failed";
				warnThrottled(this.logger, "sync-shape", "[wakatime] cloud summaries response has an unexpected shape; kept the previous snapshot");
				return null;
			}
			const totals = data.data ?? [];
			const sum = (pick) => totals.reduce((acc, item) => acc + Math.max(0, pick(item?.grand_total ?? {}) ?? 0), 0);
			const summary = {
				syncedAt: Date.now(),
				inputTokens: sum((g) => g.ai_input_tokens),
				cachedInputTokens: sum((g) => g.ai_cached_input_tokens),
				outputTokens: sum((g) => g.ai_output_tokens),
				promptChars: sum((g) => g.ai_prompt_length_sum),
				sessions: sum((g) => g.ai_sessions),
				promptEvents: sum((g) => g.ai_prompt_events_total)
			};
			this.cache = {
				secret,
				summary
			};
			this.failure = void 0;
			return summary;
		} catch (error) {
			warnThrottled(this.logger, "sync-failed", "[wakatime] cloud summaries request failed: " + String(error));
			this.failure = error instanceof WakaTimeError && (error.status === 401 || error.status === 403) ? "rejected" : "failed";
			return null;
		}
	}
};
//#endregion
//#region src/metrics.ts
function formatThinkingDuration(millis) {
	const totalSeconds = Math.floor(Math.max(millis, 0) / 1e3);
	const pad = (value) => String(value).padStart(2, "0");
	const hours = Math.floor(totalSeconds / 3600);
	const minutes = Math.floor(totalSeconds % 3600 / 60);
	return `${pad(hours)}:${pad(minutes)}:${pad(totalSeconds % 60)}`;
}
function averageOutputSpeed(outputTokens, thinkingMs) {
	if (thinkingMs <= 0) return 0;
	return Math.floor(outputTokens / (thinkingMs / 1e3));
}
function effectiveTokens(stats) {
	return stats.inputTokens + (stats.cacheReadTokens ?? 0) + (stats.cacheWriteTokens ?? 0) + stats.outputTokens;
}
//#endregion
//#region src/translation/index.ts
let currentLanguage = DEFAULT_LANGUAGE;
const cache = /* @__PURE__ */ new Map();
function parseTranslationSection(text) {
	const result = {};
	let inTranslation = false;
	for (const rawLine of text.split(/\r?\n/)) {
		const line = rawLine.trim();
		if (!line) continue;
		if (line.startsWith("[") && line.endsWith("]")) {
			inTranslation = line === "[translation]";
			continue;
		}
		if (!inTranslation) continue;
		const equalIndex = line.indexOf("=");
		if (equalIndex <= 0) continue;
		const key = line.slice(0, equalIndex).trim();
		const value = line.slice(equalIndex + 1).trim();
		if (key) result[key] = value;
	}
	return result;
}
function loadTable(locale) {
	const cached = cache.get(locale);
	if (cached) return cached;
	let table = {};
	try {
		const url = new URL(`./${locale}.ini`, import.meta.url);
		table = parseTranslationSection(readFileSync(url, "utf-8"));
	} catch {
		return table;
	}
	cache.set(locale, table);
	return table;
}
function translate(key, locale = currentLanguage) {
	const direct = loadTable(locale)[key];
	if (direct !== void 0) return direct;
	if (locale !== "zh-CN") {
		const fallback = loadTable(FALLBACK_LANGUAGE)[key];
		if (fallback !== void 0) return fallback;
	}
	return key;
}
function setLanguage(locale) {
	currentLanguage = SUPPORTED_LANGUAGES.includes(locale) ? locale : DEFAULT_LANGUAGE;
	return currentLanguage;
}
function getLanguage() {
	return currentLanguage;
}
//#endregion
//#region src/tools/index.ts
function describeRejection(message) {
	if (/scope|permission|unauthor|credential|api key|token|401/i.test(message)) return translate("status.rejectedCredential");
	if (/network|fetch|timeout|ECONN|ENOTFOUND|EAI_AGAIN|socket/i.test(message)) return translate("status.rejectedNetwork");
	return translate("status.rejectedOther");
}
function formatTimestamp(ms) {
	const date = new Date(ms);
	const pad = (value) => String(value).padStart(2, "0");
	const offsetMinutes = -date.getTimezoneOffset();
	const sign = offsetMinutes >= 0 ? "+" : "-";
	const absMinutes = Math.abs(offsetMinutes);
	return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}${sign}${pad(Math.floor(absMinutes / 60))}:${pad(absMinutes % 60)}`;
}
const CONFIG_KEYS = [
	"enabled",
	"locale",
	"reportInterval",
	"reportEnabled",
	"includeTokens",
	"includePrompts",
	"debug",
	"tableBorders",
	"digitGrouping"
];
const KEY_TYPES = {
	enabled: "boolean",
	locale: "string",
	reportInterval: "number",
	reportEnabled: "boolean",
	includeTokens: "boolean",
	includePrompts: "boolean",
	debug: "boolean",
	tableBorders: "boolean",
	digitGrouping: "string"
};
const KEY_VALUES = {
	digitGrouping: ["thousand", "myriad"],
	locale: ["zh-CN", "en-US"]
};
var WakatimeTools = class {
	options;
	constructor(options) {
		this.options = options;
	}
	register(ctx) {
		ctx.tools.register(defineTool({
			name: "wakatime_config",
			description: "Read or update WakaTime plugin configuration and the credential of one slot. The two slots must belong to the same WakaTime account, a slot supplied by an environment variable rejects saves, and reporting stays paused until both slots are set. Plaintext is never read back.",
			parameters: {
				op: {
					type: "string",
					enum: [
						"get",
						"set",
						"set_credential"
					],
					description: "get: read config; set: update one config key; set_credential: save or replace the credential of one slot (overwrite only, never read back)",
					required: true
				},
				key: {
					type: "string",
					description: "Config key for op=set"
				},
				value: {
					type: "json",
					description: "Config value for op=set"
				},
				slot: {
					type: "string",
					enum: ["write", "read"],
					description: "Credential slot for op=set_credential (required together with secret): write accepts a WakaTime API key and is used for heartbeats; read accepts a personal OAuth token and is used for stats"
				},
				secret: {
					type: "string",
					description: "API key for slot=write, OAuth access token for slot=read (overwrite only, never read back)"
				}
			},
			output: {
				schema: { type: "string" },
				render: (_args, value) => [{
					type: "text",
					text: value
				}]
			},
			execute: (args) => this.handleConfig(args)
		}));
		ctx.tools.register(defineTool({
			name: "wakatime_logout",
			description: "Clear both locally stored WakaTime credential slots (slots supplied by environment variables are skipped and reported). Local stats are kept.",
			parameters: {},
			output: {
				schema: { type: "string" },
				render: (_args, value) => [{
					type: "text",
					text: value
				}]
			},
			execute: async () => {
				let skipped = [];
				try {
					skipped = await this.options.auth.clearCredential();
				} catch (error) {
					if (error instanceof CredentialInputError && error.code === "env_locked") return translate("credential.errEnvLocked");
					if (error instanceof ConfigReadOnlyError) return translate("credential.errConfigReadonly");
					return translate("credential.errUnknownFailure");
				}
				if (skipped.length === 0) return translate("credential.cleared");
				const names = skipped.map((slot) => slot === "write" ? translate("status.slotWrite") : translate("status.slotRead"));
				return translate("credential.cleared") + "\n" + translate("credential.clearSkipped") + ": " + names.join(" / ");
			}
		}));
		ctx.tools.register(defineTool({
			name: "wakatime_status",
			description: "Show the WakaTime credential status per slot: mask values, write-scope probe, same-account verdict and the reporting runtime state.",
			parameters: {},
			output: {
				schema: { type: "string" },
				render: (_args, value) => [{
					type: "text",
					text: value
				}]
			},
			execute: async () => {
				await this.options.refresh?.();
				const status = await this.options.auth.getStatus();
				const slotLine = (slot) => {
					if (!slot.configured) return translate("status.slotMissing");
					return ((slot.fromEnv ? translate("credential.fromEnv") + " " : "") + (slot.maskedSecret ?? "")).trim();
				};
				const verdict = status.sameAccount === "same" ? translate("status.sameAccountSame") : status.sameAccount === "different" ? translate("status.sameAccountDifferent") : translate("status.sameAccountUnknown");
				const lines = [status.configured ? translate("status.configured") : translate("status.notConfigured")];
				lines.push(translate("status.slotWrite") + ": " + slotLine(status.write));
				lines.push(translate("status.slotRead") + ": " + slotLine(status.read));
				if (status.username) lines.push(translate("status.username") + ": " + status.username);
				lines.push(translate("status.sameAccount") + ": " + verdict);
				const transmissionNow = this.options.transmission?.();
				if (status.write.configured && (transmissionNow === void 0 || transmissionNow.rejected === null)) lines.push(translate("status.writeScope") + ": " + (status.writeScope === "ok" ? translate("status.writeScopeOk") : status.writeScope === "missing" ? translate("status.writeScopeMissing") : translate("status.writeScopeUnknown")));
				lines.push(translate("credential.hidden"));
				const transmission = transmissionNow;
				if (transmission !== void 0) {
					lines.push(translate("status.queued") + ": " + transmission.queued);
					if (transmission.failed > 0) lines.push(translate("status.failed") + ": " + transmission.failed);
					lines.push(transmission.lastSuccessAt === null ? translate("status.neverSuccess") : translate("status.lastSuccess") + ": " + formatTimestamp(transmission.lastSuccessAt));
					if (transmission.rejected !== null) lines.push(translate("status.rejected") + ": " + describeRejection(transmission.rejected.message));
				}
				if (this.options.dataReadOnly?.() === true) lines.push(translate("status.dataReadOnlyTitle") + ": " + translate("status.dataReadOnlyDetail"));
				return lines.join("\n");
			}
		}));
		ctx.tools.register(defineTool({
			name: "wakatime_stats",
			description: "Show aggregated Agent collaboration battle stats for DSH sessions.",
			parameters: {},
			output: {
				schema: { type: "string" },
				render: (_args, value) => [{
					type: "text",
					text: value
				}]
			},
			execute: async () => {
				await this.options.refresh?.();
				const stats = {
					...this.options.resolveStats().aggregate,
					sessionId: "(local)",
					lastPromptLength: 0
				};
				const speed = averageOutputSpeed(stats.outputTokens, stats.thinkingMs);
				return [
					translate("stats.title") + ":",
					translate("stats.promptChars") + ": " + stats.promptChars,
					translate("stats.promptEstimate") + ": " + stats.promptTokens,
					translate("stats.thinkingMs") + ": " + formatThinkingDuration(stats.thinkingMs),
					translate("stats.outputTokens") + ": " + stats.outputTokens,
					translate("stats.apiEffectiveTokens") + ": " + effectiveTokens(stats),
					translate("stats.cacheHitTokens") + ": " + stats.cacheReadTokens,
					translate("stats.avgOutputSpeed") + ": " + translate("stats.tokenPerSecond").replace("{n}", String(speed)),
					translate("stats.inputTokens") + ": " + stats.inputTokens
				].join("\n");
			}
		}));
	}
	async handleConfig(args) {
		const op = String(args.op ?? "");
		if (op === "get") return this.describeConfig();
		if (op === "set") return this.setConfig(args);
		if (op === "set_credential") {
			const slot = String(args.slot ?? "");
			if (slot !== "write" && slot !== "read") return translate("config.invalidSlot");
			return this.setCredential(slot, String(args.secret ?? ""));
		}
		return translate("config.writeError") + ": " + translate("config.unknownOp");
	}
	async describeConfig() {
		const config = this.options.runtimeConfig.get();
		const status = await this.options.auth.getStatus({ resolveAccount: false });
		const credential = (slot) => slot.configured ? ((slot.fromEnv ? translate("credential.fromEnv") + " " : "") + (slot.maskedSecret ?? "")).trim() : translate("status.slotMissing");
		return [
			"enabled=" + config.enabled,
			"locale=" + config.locale,
			"reportInterval=" + config.reportInterval,
			"reportEnabled=" + config.reportEnabled,
			"includeTokens=" + config.includeTokens,
			"includePrompts=" + config.includePrompts,
			"debug=" + config.debug,
			"tableBorders=" + config.tableBorders,
			"digitGrouping=" + config.digitGrouping,
			"credential.write=" + credential(status.write),
			"credential.read=" + credential(status.read),
			"sameAccount=" + status.sameAccount
		].join("\n");
	}
	async setConfig(args) {
		const key = String(args.key ?? "");
		const value = args.value;
		if (!CONFIG_KEYS.includes(key)) return translate("config.unknownKey") + ": " + key;
		const type = KEY_TYPES[key];
		if (typeof value !== type) return translate("config.invalidValue") + ": " + key + " " + translate("config.typeRequired").replace("{type}", type);
		const allowed = KEY_VALUES[key];
		if (allowed !== void 0 && !allowed.includes(String(value))) return translate("config.invalidValue") + ": " + key + " (" + allowed.join(" | ") + ")";
		if (validateConfigPatch({ [key]: value }) !== null) return translate("config.invalidValue") + ": " + key;
		try {
			await this.options.runtimeConfig.update({ [key]: value });
			return key + "=" + String(value);
		} catch (error) {
			if (error instanceof ConfigReadOnlyError) return translate("config.readonly");
			return translate("config.writeError");
		}
	}
	async setCredential(slot, secret) {
		try {
			const result = await this.options.auth.setCredential(slot, secret);
			const slotName = slot === "write" ? translate("status.slotWrite") : translate("status.slotRead");
			const suffix = result.username === void 0 ? "" : ": " + result.username;
			const head = (result.existed ? translate("credential.unchanged") : result.replaced ? translate("credential.replaced") : translate("credential.added")) + " [" + slotName + "]" + suffix;
			return result.paired ? head : head + "\n" + translate("credential.partial");
		} catch (error) {
			if (error instanceof CredentialInputError) switch (error.code) {
				case "empty": return translate("credential.errEmpty");
				case "client_secret": return translate("credential.errClientSecret");
				case "api_key_format": return translate("credential.errApiKeyFormat");
				case "oauth_format": return translate("credential.errOauthFormat");
				case "unknown_format": return translate("credential.errUnknownFormat");
				case "wrong_slot": return translate("credential.errWrongSlot");
				case "env_locked": return translate("credential.errEnvLocked");
				case "write_scope": return translate("credential.errWriteScope");
				case "read_scope": return translate("credential.errReadScope");
				case "network": return translate("credential.errNetwork");
				case "different_account": return translate("credential.errDifferentAccount");
			}
			if (error instanceof ConfigReadOnlyError) return translate("credential.errConfigReadonly");
			return translate("credential.errUnknownFailure");
		}
	}
};
//#endregion
//#region src/webui/index.ts
const BODY_LIMIT = 65536;
const PATCH_FIELDS = {
	enabled: { type: "boolean" },
	reportInterval: { type: "number" },
	reportEnabled: { type: "boolean" },
	includeTokens: { type: "boolean" },
	includePrompts: { type: "boolean" },
	debug: { type: "boolean" },
	tableBorders: { type: "boolean" },
	digitGrouping: {
		type: "string",
		values: ["thousand", "myriad"]
	}
};
function attachWebUi(ctx, deps) {
	let disposeRoutes;
	const registerRoutes = () => {
		const webServer = ctx.get("webServer", false);
		if (!webServer) return;
		const safe = (handler) => (req, res) => {
			if (req.method === "OPTIONS") {
				res.writeHead(204, { Allow: "GET, POST, OPTIONS" });
				res.end();
				return;
			}
			handler(req, res).catch((error) => {
				const reason = error instanceof Error ? error.message : String(error);
				deps.logger?.warn?.("[wakatime] web request failed: " + reason);
				if (res.headersSent) {
					if (!res.writableEnded) res.end();
					return;
				}
				if (error instanceof PayloadTooLargeError) {
					writeJson(res, 413, {
						ok: false,
						error: "payload too large"
					});
					return;
				}
				writeJson(res, 500, {
					ok: false,
					error: "internal error"
				});
			});
		};
		const disposers = [];
		try {
			disposers.push(webServer.register({
				kind: "exact",
				path: WEB_STATUS_PATH,
				handler: safe((req, res) => handleStatus(req, res, deps))
			}));
			disposers.push(webServer.register({
				kind: "exact",
				path: WEB_CONFIG_PATH,
				handler: safe((req, res) => handleConfig(req, res, deps))
			}));
			disposers.push(webServer.register({
				kind: "exact",
				path: WEB_CREDENTIAL_PATH,
				handler: safe((req, res) => handleCredential(req, res, deps))
			}));
			disposers.push(webServer.register({
				kind: "exact",
				path: WEB_CREDENTIAL_CLEAR_PATH,
				handler: safe((req, res) => handleCredentialClear(req, res, deps))
			}));
			disposers.push(webServer.register({
				kind: "exact",
				path: WEB_LOGS_PATH,
				handler: safe((req, res) => handleLogs(req, res, deps))
			}));
			disposers.push(webServer.register({
				kind: "exact",
				path: WEB_RETRY_PATH,
				handler: safe((req, res) => handleRetry(req, res, deps))
			}));
			disposers.push(webServer.register({
				kind: "exact",
				path: WEB_SYNC_PATH,
				handler: safe((req, res) => handleSync(req, res, deps))
			}));
			disposers.push(webServer.register({
				kind: "exact",
				path: WEB_MIGRATE_PATH,
				handler: safe((req, res) => handleMigrate(req, res, deps))
			}));
		} catch (error) {
			for (const dispose of disposers) try {
				dispose();
			} catch {}
			const reason = error instanceof Error ? error.message : String(error);
			deps.logger?.warn?.("[wakatime] failed to register web routes: " + reason);
			return;
		}
		disposeRoutes = () => {
			for (const dispose of disposers) try {
				dispose();
			} catch {}
		};
	};
	registerRoutes();
	ctx.on("internal/service", (name) => {
		if (name !== "webServer") return;
		disposeRoutes?.();
		disposeRoutes = void 0;
		registerRoutes();
	});
	ctx.effect(() => () => {
		disposeRoutes?.();
	});
}
async function handleStatus(req, res, deps) {
	if (req.method !== "GET") {
		methodNotAllowed(res);
		return;
	}
	if (req.headers["x-dsh-wakatime-client"] !== "1") {
		writeJson(res, 403, {
			ok: false,
			error: "client header required"
		});
		return;
	}
	await deps.store.reloadIfChanged();
	const status = await deps.auth.getStatus({ resolveAccount: false });
	const config = deps.runtimeConfig.get();
	const legacy = deps.store.legacyStatus();
	const slotOf = (slot) => ({
		configured: slot.configured,
		fromEnv: slot.fromEnv,
		...slot.maskedSecret === void 0 ? {} : { maskedSecret: slot.maskedSecret },
		...slot.updatedAt === void 0 ? {} : { updatedAt: slot.updatedAt }
	});
	writeJson(res, 200, {
		configured: status.configured,
		fromEnv: status.fromEnv,
		write: slotOf(status.write),
		read: slotOf(status.read),
		sameAccount: status.sameAccount,
		...status.username === void 0 ? {} : { username: status.username },
		...status.writeScope === void 0 ? {} : { writeScope: status.writeScope },
		...deps.configManager.isReadOnly() ? { readOnly: true } : {},
		...deps.store.isWriteBlocked() && deps.store.legacyStatus() === null ? { dataReadOnly: true } : {},
		config: {
			enabled: config.enabled,
			reportInterval: config.reportInterval,
			reportEnabled: config.reportEnabled,
			includeTokens: config.includeTokens,
			includePrompts: config.includePrompts,
			debug: config.debug,
			tableBorders: config.tableBorders,
			digitGrouping: config.digitGrouping
		},
		stats: resolveStatsView(deps.store.snapshot()),
		transmission: deps.heartbeat.transmissionStatus(),
		...legacy === null ? {} : { legacy }
	});
}
async function handleConfig(req, res, deps) {
	if (req.method !== "POST") {
		methodNotAllowed(res);
		return;
	}
	if (!guardRequest(req, res)) return;
	let payload;
	try {
		payload = JSON.parse(await readBody(req));
	} catch (error) {
		if (error instanceof PayloadTooLargeError) {
			writeJson(res, 413, {
				ok: false,
				error: "payload too large"
			});
			return;
		}
		writeJson(res, 400, {
			ok: false,
			error: "invalid json body"
		});
		return;
	}
	const patch = sanitizePatch(payload);
	if (!patch) {
		writeJson(res, 400, {
			ok: false,
			error: "invalid config patch"
		});
		return;
	}
	if (Object.keys(patch).length === 0) {
		writeJson(res, 400, {
			ok: false,
			error: "invalid config patch"
		});
		return;
	}
	const invalid = validateConfigPatch(patch);
	if (invalid !== null) {
		writeJson(res, 400, {
			ok: false,
			error: "invalid-value",
			field: invalid
		});
		return;
	}
	try {
		await deps.runtimeConfig.update(patch);
	} catch (error) {
		if (error instanceof ConfigReadOnlyError) {
			writeJson(res, 409, {
				ok: false,
				error: "config_readonly"
			});
			return;
		}
		deps.logger?.warn?.("[wakatime] failed to persist config: " + String(error));
		writeJson(res, 500, {
			ok: false,
			error: "persist_failed"
		});
		return;
	}
	writeJson(res, 200, { ok: true });
}
async function handleCredential(req, res, deps) {
	if (req.method !== "POST") {
		methodNotAllowed(res);
		return;
	}
	if (!guardRequest(req, res)) return;
	let payload;
	try {
		payload = JSON.parse(await readBody(req));
	} catch (error) {
		if (error instanceof PayloadTooLargeError) {
			writeJson(res, 413, {
				ok: false,
				error: "payload too large"
			});
			return;
		}
		writeJson(res, 400, {
			ok: false,
			error: "invalid json body"
		});
		return;
	}
	if (typeof payload !== "object" || payload === null) {
		writeJson(res, 400, {
			ok: false,
			error: "invalid json body"
		});
		return;
	}
	const slot = payload.slot === "write" || payload.slot === "read" ? payload.slot : void 0;
	if (slot === void 0) {
		writeJson(res, 400, {
			ok: false,
			error: "slot is required"
		});
		return;
	}
	try {
		const secret = typeof payload.secret === "string" ? payload.secret : "";
		const result = await deps.auth.setCredential(slot, secret);
		writeJson(res, 200, {
			ok: true,
			slot: result.slot,
			maskedSecret: result.maskedSecret,
			credentialUpdatedAt: result.updatedAt,
			username: result.username ?? null,
			existed: result.existed,
			replaced: result.replaced,
			sameAccount: result.sameAccount,
			paired: result.paired,
			...result.writeScope === void 0 ? {} : { writeScope: result.writeScope }
		});
	} catch (error) {
		if (error instanceof CredentialInputError) {
			writeJson(res, error.code === "env_locked" ? 409 : 400, {
				ok: false,
				error: error.code
			});
			return;
		}
		if (error instanceof ConfigReadOnlyError) {
			writeJson(res, 409, {
				ok: false,
				error: "config_readonly"
			});
			return;
		}
		deps.logger?.warn?.("[wakatime] failed to save credential: " + String(error));
		writeJson(res, 500, {
			ok: false,
			error: "persist_failed"
		});
	}
}
async function handleCredentialClear(req, res, deps) {
	if (req.method !== "POST") {
		methodNotAllowed(res);
		return;
	}
	if (!guardRequest(req, res)) return;
	let payload = {};
	try {
		const raw = await readBody(req);
		const parsed = raw.trim() === "" ? {} : JSON.parse(raw);
		if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
			writeJson(res, 400, {
				ok: false,
				error: "invalid json body"
			});
			return;
		}
		payload = parsed;
	} catch (error) {
		if (error instanceof PayloadTooLargeError) {
			writeJson(res, 413, {
				ok: false,
				error: "payload too large"
			});
			return;
		}
		writeJson(res, 400, {
			ok: false,
			error: "invalid json body"
		});
		return;
	}
	if (payload.slot !== void 0 && payload.slot !== "write" && payload.slot !== "read") {
		writeJson(res, 400, {
			ok: false,
			error: "invalid slot"
		});
		return;
	}
	let skipped = [];
	try {
		skipped = await deps.auth.clearCredential(payload.slot === "write" || payload.slot === "read" ? payload.slot : void 0);
	} catch (error) {
		if (error instanceof ConfigReadOnlyError) {
			writeJson(res, 409, {
				ok: false,
				error: "config_readonly"
			});
			return;
		}
		if (error instanceof CredentialInputError) {
			writeJson(res, 409, {
				ok: false,
				error: error.code
			});
			return;
		}
		deps.logger?.warn?.("[wakatime] failed to clear credential: " + String(error));
		writeJson(res, 500, {
			ok: false,
			error: "persist_failed"
		});
		return;
	}
	writeJson(res, 200, {
		ok: true,
		...skipped.length === 0 ? {} : { skipped }
	});
}
async function handleLogs(req, res, deps) {
	if (req.method !== "GET") {
		methodNotAllowed(res);
		return;
	}
	if (req.headers["x-dsh-wakatime-client"] !== "1") {
		writeJson(res, 403, {
			ok: false,
			error: "client header required"
		});
		return;
	}
	await deps.store.reloadIfChanged();
	const local = deps.heartbeat.pendingState();
	const disk = deps.store.pending();
	const localFailedIds = new Set(local.failed.map((task) => task.id));
	const failed = new Map([...disk.failed, ...local.failed].map((task) => [task.id, task]));
	const merged = /* @__PURE__ */ new Map();
	for (const entry of [...disk.report, ...deps.heartbeat.reportLog()]) merged.set(entry.id, entry);
	writeJson(res, 200, trimReportLog([...merged.values()]).sort((a, b) => b.time - a.time).map((entry) => {
		const task = entry.taskId !== void 0 ? failed.get(entry.taskId) : void 0;
		const localTask = entry.taskId !== void 0 && localFailedIds.has(entry.taskId);
		return {
			id: entry.id,
			time: entry.time,
			kind: entry.kind,
			count: entry.count,
			ok: entry.ok,
			...entry.state !== void 0 ? { state: entry.state } : {},
			...entry.error !== void 0 ? { error: entry.error } : {},
			...entry.detail !== void 0 ? { detail: entry.detail } : {},
			...entry.taskId !== void 0 ? { taskId: entry.taskId } : {},
			...task !== void 0 ? {
				entity: task.heartbeat.entity,
				attempts: task.attempts
			} : {},
			...entry.taskId === void 0 ? {} : { retryable: localTask }
		};
	}));
}
async function handleRetry(req, res, deps) {
	if (req.method !== "POST") {
		methodNotAllowed(res);
		return;
	}
	if (!guardRequest(req, res)) return;
	let payload;
	try {
		payload = JSON.parse(await readBody(req));
	} catch (error) {
		if (error instanceof PayloadTooLargeError) {
			writeJson(res, 413, {
				ok: false,
				error: "payload too large"
			});
			return;
		}
		writeJson(res, 400, {
			ok: false,
			error: "invalid json body"
		});
		return;
	}
	if (typeof payload !== "object" || payload === null) {
		writeJson(res, 400, {
			ok: false,
			error: "invalid json body"
		});
		return;
	}
	if (typeof payload.id !== "string" || payload.id === "") {
		writeJson(res, 400, {
			ok: false,
			error: "id is required"
		});
		return;
	}
	if (!deps.heartbeat.retryFailedTask(payload.id)) {
		writeJson(res, 404, {
			ok: false,
			error: "task not found"
		});
		return;
	}
	if (!await deps.heartbeat.whenIdle()) {
		writeJson(res, 503, {
			ok: false,
			error: "push busy"
		});
		return;
	}
	await deps.heartbeat.push();
	writeJson(res, 200, { ok: true });
}
async function handleSync(req, res, deps) {
	if (req.method !== "GET") {
		methodNotAllowed(res);
		return;
	}
	if (!guardOrigin(req, res)) return;
	if (req.headers["x-dsh-wakatime-client"] !== "1") {
		writeJson(res, 403, {
			ok: false,
			error: "client header required"
		});
		return;
	}
	await deps.store.reloadIfChanged();
	const force = isForceRequest(req);
	const data = await deps.sync.sync({ force });
	if (data !== null) {
		deps.store.setCloud(data);
		writeJson(res, 200, {
			ok: true,
			data: resolveStatsView(deps.store.snapshot())
		});
		return;
	}
	const status = await deps.auth.getStatus({ resolveAccount: false });
	const failure = deps.sync.lastFailure();
	writeJson(res, 200, {
		ok: false,
		error: failure === "unconfigured" || failure === void 0 && !status.read.configured ? "credential not configured" : failure === "rejected" ? "credential rejected" : "sync failed (network or upstream error)"
	});
}
async function handleMigrate(req, res, deps) {
	if (req.method !== "POST") {
		methodNotAllowed(res);
		return;
	}
	if (!guardRequest(req, res)) return;
	if (!await deps.migrate()) {
		if (deps.store.legacyStatus() === null) {
			writeJson(res, 200, {
				ok: true,
				data: resolveStatsView(deps.store.snapshot())
			});
			return;
		}
		writeJson(res, 500, {
			ok: false,
			error: "migration failed"
		});
		return;
	}
	writeJson(res, 200, {
		ok: true,
		data: resolveStatsView(deps.store.snapshot())
	});
}
function guardOrigin(req, res) {
	const origin = req.headers.origin;
	const host = req.headers.host;
	if (typeof origin !== "string" || origin === "" || typeof host !== "string") return true;
	if (isSameOrigin(origin, host)) return true;
	writeJson(res, 403, {
		ok: false,
		error: "origin not allowed"
	});
	return false;
}
function isSameOrigin(origin, host) {
	const loopback = /* @__PURE__ */ new Set([
		"localhost",
		"127.0.0.1",
		"[::1]",
		"::1"
	]);
	try {
		const parsed = new URL(origin);
		const originHost = parsed.host.toLowerCase();
		const requestHost = host.toLowerCase();
		if (originHost === requestHost) return true;
		const originName = parsed.hostname.toLowerCase();
		const requestName = requestHost.startsWith("[") ? requestHost.slice(0, requestHost.indexOf("]") + 1) : requestHost.split(":")[0];
		return loopback.has(originName) && loopback.has(requestName);
	} catch {
		return false;
	}
}
function guardRequest(req, res) {
	if (!guardOrigin(req, res)) return false;
	if (!String(req.headers["content-type"] ?? "").toLowerCase().startsWith("application/json")) {
		writeJson(res, 415, {
			ok: false,
			error: "content-type must be application/json"
		});
		return false;
	}
	return true;
}
function isForceRequest(req) {
	const flag = req.headers[SYNC_FORCE_HEADER];
	if (Array.isArray(flag)) return flag.some((item) => item === "1");
	return flag === "1";
}
function sanitizePatch(value) {
	if (typeof value !== "object" || value === null || Array.isArray(value)) return void 0;
	const patch = {};
	for (const [key, spec] of Object.entries(PATCH_FIELDS)) {
		const raw = value[key];
		if (raw === void 0) continue;
		if (spec.type === "boolean" && typeof raw !== "boolean") return void 0;
		if (spec.type === "string" && typeof raw !== "string") return void 0;
		if (spec.type === "number" && (typeof raw !== "number" || !Number.isFinite(raw) || raw < 0)) return void 0;
		if (spec.values !== void 0 && !spec.values.includes(String(raw))) return void 0;
		patch[key] = raw;
	}
	return patch;
}
var PayloadTooLargeError = class extends Error {};
function readBody(req) {
	return new Promise((resolve, reject) => {
		let data = "";
		let settled = false;
		const settle = (finish) => {
			if (settled) return;
			settled = true;
			finish();
		};
		let bytes = 0;
		req.on("data", (chunk) => {
			bytes += chunk.length;
			data += chunk.toString("utf8");
			if (bytes > BODY_LIMIT) {
				req.removeAllListeners("data");
				req.resume();
				settle(() => reject(new PayloadTooLargeError("request body too large")));
			}
		});
		req.on("end", () => settle(() => resolve(data)));
		req.on("error", (error) => settle(() => reject(error)));
		req.on("close", () => settle(() => reject(/* @__PURE__ */ new Error("request closed"))));
	});
}
function methodNotAllowed(res) {
	writeJson(res, 405, {
		ok: false,
		error: "method not allowed"
	});
}
function writeJson(res, code, body) {
	res.writeHead(code, {
		"content-type": "application/json; charset=utf-8",
		"cache-control": "no-cache"
	});
	res.end(JSON.stringify(body));
}
//#endregion
//#region src/index.ts
const name = "wakatime";
const inject = ["tools"];
function apply(ctx, config) {
	setLanguage(config.locale || "zh-CN");
	const logger = ctx.logger;
	const http = new FetchHttpClient();
	let debugEnabled = () => false;
	const pluginLogger = logger === void 0 ? void 0 : {
		info: (message) => {
			if (debugEnabled()) logger.info?.(message);
		},
		warn: (message) => {
			logger.warn?.(message);
		},
		error: (message) => {
			logger.error?.(message);
		}
	};
	const configManager = new ConfigManagerImpl((message) => {
		pluginLogger?.warn?.(message);
	});
	const runtimeConfig = new RuntimeConfig(config, configManager);
	debugEnabled = () => runtimeConfig.get().debug || process.env["WAKATIME_DEBUG"] === "1";
	const auth = new AuthManagerImpl(http, configManager, pluginLogger);
	const store = new LocalStore({ logger: pluginLogger });
	const heartbeat = new HeartbeatEngineImpl(http, async () => auth.getWriteAuthHeader(), {
		enabled: config.enabled,
		includeTokens: config.includeTokens,
		includePrompts: config.includePrompts,
		logger: pluginLogger,
		onPendingChange: (state) => {
			store.setPending(state);
		}
	});
	const stats = new StatsTracker({ onChange: (totals) => {
		store.setStats(totals);
	} });
	const collector = new SessionEventCollector({
		heartbeat,
		stats,
		project: new ProjectDetector(),
		logger: pluginLogger
	});
	const cloudSync = new CloudSync(http, auth, pluginLogger);
	const resolveStats = () => resolveStatsView(store.snapshot());
	const tools = new WakatimeTools({
		auth,
		runtimeConfig,
		resolveStats,
		refresh: () => store.reloadIfChanged(),
		transmission: () => heartbeat.transmissionStatus(),
		dataReadOnly: () => store.isWriteBlocked()
	});
	let markStoreReady;
	const storeReady = new Promise((resolve) => {
		markStoreReady = resolve;
	});
	const handleCredentialChange = async () => {
		await storeReady;
		heartbeat.resetTransmissionState();
		cloudSync.reset();
		store.setCloud(null);
		const data = await cloudSync.sync({ force: true });
		if (data !== null) {
			store.setCloud(data);
			store.save();
		}
	};
	const pushOnce = async () => {
		await storeReady;
		if (!runtimeConfig.get().reportEnabled) return;
		await heartbeat.push();
	};
	const pushSafely = () => {
		pushOnce().catch((error) => {
			logger?.warn?.(`[wakatime] push round failed: ${String(error)}`);
		});
	};
	ctx.effect(() => async () => {
		store.setStats(stats.drain());
		store.setPending(heartbeat.pendingState());
		await store.flush();
	});
	collector.attach(ctx);
	tools.register(ctx);
	let reportTimer;
	let disposed = false;
	const scheduleReport = () => {
		if (disposed) return;
		if (reportTimer !== void 0) clearInterval(reportTimer);
		const requested = runtimeConfig.get().reportInterval;
		const intervalMs = (Number.isFinite(requested) ? Math.min(REPORT_INTERVAL_MAX_SECONDS, Math.max(1, requested)) : REPORT_INTERVAL_MAX_SECONDS) * 1e3;
		reportTimer = setInterval(() => {
			pushSafely();
		}, intervalMs);
		reportTimer.unref?.();
	};
	ctx.effect(() => runtimeConfig.onChange((next) => {
		heartbeat.updateOptions({
			enabled: next.enabled,
			includeTokens: next.includeTokens,
			includePrompts: next.includePrompts
		});
		setLanguage(next.locale || "zh-CN");
		scheduleReport();
	}));
	ctx.effect(() => auth.onChange(() => {
		handleCredentialChange();
	}));
	const restoreConfig = configManager.load().then((stored) => stored?.settings ? runtimeConfig.mergeStored(stored.settings) : void 0).catch(() => {});
	const restoreStore = async () => {
		await store.load();
		stats.seed(store.stats());
		if (store.canRestorePending()) heartbeat.restorePending(store.pending());
		store.setStats(stats.totals());
		store.setPending(heartbeat.pendingState());
		store.save();
	};
	Promise.all([restoreStore().catch((error) => {
		logger?.warn?.("[wakatime] failed to restore local data: " + String(error));
	}), restoreConfig]).finally(() => {
		markStoreReady();
	});
	ctx.effect(() => {
		scheduleReport();
		pushSafely();
		const offlineTimer = setInterval(() => {
			pushSafely();
		}, OFFLINE_FLUSH_INTERVAL_MS);
		offlineTimer.unref?.();
		return () => {
			disposed = true;
			if (reportTimer !== void 0) clearInterval(reportTimer);
			clearInterval(offlineTimer);
		};
	});
	const migrateLegacy = async () => {
		const legacy = await store.migrateLegacy();
		if (legacy === null) return false;
		stats.seed(legacy.stats);
		heartbeat.restorePending(legacy.pending);
		store.setStats(stats.totals());
		store.setPending(heartbeat.pendingState());
		store.save();
		return true;
	};
	attachWebUi(ctx, {
		runtimeConfig,
		configManager,
		auth,
		heartbeat,
		sync: cloudSync,
		store,
		migrate: migrateLegacy,
		logger: pluginLogger
	});
	if (debugEnabled()) logger?.info?.("[wakatime] plugin active");
}
//#endregion
export { AuthManagerImpl, CloudSync, Config, ConfigManagerImpl, FetchHttpClient, HeartbeatEngineImpl, LocalStore, ProjectDetector, RuntimeConfig, SessionEventCollector, StatsTracker, WakaTimeError, WakatimeTools, apply, compressPendingQueue, detectCredentialType, detectSlotCredential, emptyStore, emptyTotals, getLanguage, inject, maskCredential, mergeAdjacentEntries, name, normalizePendingState, normalizeStore, normalizeTotals, pickUsername, probeSameAccount, resolveStatsView, setLanguage, translate };
