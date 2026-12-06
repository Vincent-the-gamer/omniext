/**
 * 导出目标：把抓到的请求打包成第三方接口工具可以直接导入的集合。
 *
 * Postman（Collection v2.1）和 ApiPost（单机版原生项目 JSON）共用同一份
 * `ExportableRequest`，两边的字段映射保持一一对应：请求方法、URL 与查询参数、
 * 请求头、Cookie、请求体（json / form / raw）、响应示例（状态、响应头、响应体）。
 * 要支持 Apifox 等其它软件时，实现一个 `ExportTarget` 并加入 `EXPORT_TARGETS`
 * 即可——界面上的下拉框会自动列出所有目标，多选导出的逻辑不需要改动。
 */

export interface ExportHeader {
    name: string;
    value: string;
}

/** 导出只用请求/响应侧的字段，避免和面板里的响应数据结构耦合。 */
export interface ExportableRequest {
    method: string;
    url: string;
    requestHeaders: ExportHeader[];
    requestBody: string;
    requestMimeType: string;
    /** 以下是响应侧信息，用于生成“响应示例”，缺省时只是不导出示例。 */
    startedDateTime?: string;
    status?: number;
    statusText?: string;
    responseHeaders?: ExportHeader[];
    responseBody?: string;
    responseMimeType?: string;
}

export interface ExportTarget {
    /** 下拉框里的 value，保持稳定。 */
    id: string;
    /** 下拉框里显示的名称。 */
    label: string;
    /** 图标路径，指向 `public/` 下的静态资源。 */
    icon?: string;
    /** 导出文件的后缀，例如 `.postman_collection.json`。 */
    filenameSuffix: string;
    /** 集合名称：单个请求与多个请求可以分别命名。 */
    collectionName: (requests: ExportableRequest[]) => string;
    /** 生成导入文件的文本内容；所有请求放在同一个集合里。 */
    build: (requests: ExportableRequest[], collectionName: string) => string;
}

interface UrlParts {
    raw: string;
    protocol: string;
    host: string;
    port: string;
    path: string;
    pathSegments: string[];
    hash: string;
    query: ExportHeader[];
}

interface RequestSummary {
    /** 写入接口描述，便于导入后还能看到抓包时的响应概览。 */
    description: string;
}

function isJsonMime(mime: string): boolean {
    return /json/i.test(mime);
}

function isFormMime(mime: string): boolean {
    return /application\/x-www-form-urlencoded/i.test(mime);
}

function requestPath(url: string): string {
    try {
        return new URL(url).pathname || "/";
    } catch {
        return url;
    }
}

/** 解析 URL，查询参数按 `URLSearchParams` 解码，和浏览器地址栏看到的一致。 */
function parseUrl(url: string): UrlParts {
    try {
        const u = new URL(url);
        return {
            raw: url,
            protocol: u.protocol.replace(":", ""),
            host: u.hostname,
            port: u.port,
            path: u.pathname || "/",
            pathSegments: u.pathname.split("/").filter(Boolean),
            hash: u.hash.replace(/^#/, ""),
            query: Array.from(u.searchParams.entries()).map(
                ([key, value]) => ({ name: key, value }),
            ),
        };
    } catch {
        return {
            raw: url,
            protocol: "",
            host: "",
            port: "",
            path: url,
            pathSegments: [],
            hash: "",
            query: [],
        };
    }
}

/** 丢掉 HTTP/2 伪头（`:authority` 之类），导入后它们只会变成无法发送的条目。 */
function cleanHeaders(headers: ExportHeader[]): ExportHeader[] {
    return headers
        .filter((h) => h.name && !h.name.startsWith(":"))
        .map((h) => ({ name: h.name, value: h.value }));
}

function findHeader(headers: ExportHeader[], name: string): string {
    const lower = name.toLowerCase();
    return headers.find((h) => h.name.toLowerCase() === lower)?.value ?? "";
}

/** 从 Cookie 请求头拆出键值，Postman 与 ApiPost 都有独立的 cookie 面板。 */
function parseCookies(headers: ExportHeader[]): ExportHeader[] {
    const raw = findHeader(headers, "cookie");
    if (!raw) return [];
    return raw
        .split(";")
        .map((part) => part.trim())
        .filter(Boolean)
        .map((part) => {
            const eq = part.indexOf("=");
            if (eq < 0) return { name: part, value: "" };
            return {
                name: part.slice(0, eq).trim(),
                value: part.slice(eq + 1).trim(),
            };
        });
}

function parseFormBody(body: string): ExportHeader[] {
    return body
        .split("&")
        .map((part) => part.trim())
        .filter(Boolean)
        .map((part) => {
            const eq = part.indexOf("=");
            const decode = (s: string) => {
                try {
                    return decodeURIComponent(s.replace(/\+/g, " "));
                } catch {
                    return s;
                }
            };
            return eq < 0
                ? { name: decode(part), value: "" }
                : {
                      name: decode(part.slice(0, eq)),
                      value: decode(part.slice(eq + 1)),
                  };
        });
}

function requestSummary(r: ExportableRequest): RequestSummary {
    const bits: string[] = [];
    if (r.startedDateTime) bits.push(`captured ${r.startedDateTime}`);
    if (r.status) {
        bits.push(`${r.status} ${r.statusText ?? ""}`.trim());
    }
    const bodySize = r.responseBody?.length ?? 0;
    bits.push(`request body ${r.requestBody.length}B`);
    bits.push(`response body ${bodySize}B`);
    return { description: bits.join(" · ") };
}

function hasResponse(r: ExportableRequest): boolean {
    return Boolean(r.status || r.responseBody || r.responseHeaders?.length);
}

/* ------------------------------------------------------------------ */
/* Postman Collection v2.1                                            */
/* ------------------------------------------------------------------ */

function postmanBody(r: ExportableRequest): Record<string, unknown> | undefined {
    if (!r.requestBody) return undefined;
    if (isFormMime(r.requestMimeType)) {
        return {
            mode: "urlencoded",
            urlencoded: parseFormBody(r.requestBody).map((p) => ({
                key: p.name,
                value: p.value,
                type: "text",
            })),
        };
    }
    return {
        mode: "raw",
        raw: r.requestBody,
        options: {
            raw: {
                language: isJsonMime(r.requestMimeType) ? "json" : "text",
            },
        },
    };
}

function postmanRequest(r: ExportableRequest) {
    const url = parseUrl(r.url);
    return {
        method: r.method,
        header: cleanHeaders(r.requestHeaders).map((h) => ({
            key: h.name,
            value: h.value,
            type: "text",
        })),
        url: {
            raw: url.raw,
            protocol: url.protocol,
            host: url.host ? url.host.split(".") : [],
            port: url.port,
            path: url.pathSegments,
            query: url.query.map((q) => ({
                key: q.name,
                value: q.value,
            })),
            hash: url.hash,
        },
        body: postmanBody(r),
        description: requestSummary(r).description,
    };
}

function postmanResponses(r: ExportableRequest) {
    if (!hasResponse(r)) return [];
    return [
        {
            name: r.status ? `${r.status} ${r.statusText ?? ""}`.trim() : "Example",
            originalRequest: postmanRequest(r),
            status: r.statusText || "OK",
            code: r.status ?? 200,
            header: cleanHeaders(r.responseHeaders ?? []).map((h) => ({
                key: h.name,
                value: h.value,
            })),
            body: r.responseBody ?? "",
            _postman_previewlanguage: isJsonMime(r.responseMimeType ?? "")
                ? "json"
                : "text",
        },
    ];
}

function postmanItem(r: ExportableRequest) {
    return {
        name: `${r.method} ${requestPath(r.url)}`,
        request: postmanRequest(r),
        response: postmanResponses(r),
    };
}

const postmanTarget: ExportTarget = {
    id: "postman",
    label: "Postman",
    icon: "/postman.svg",
    filenameSuffix: ".postman_collection.json",
    collectionName: (requests) =>
        requests.length === 1
            ? `Request: ${requests[0]?.method ?? "GET"}`
            : `Omniext Network Capture (${requests.length} requests)`,
    build: (requests, collectionName) =>
        JSON.stringify(
            {
                info: {
                    name: collectionName,
                    schema: "https://schema.getpostman.com/json/collection/v2.1.0/collection.json",
                },
                item: requests.map(postmanItem),
            },
            null,
            2,
        ),
};

/* ------------------------------------------------------------------ */
/* ApiPost（单机版 2.x 原生项目 JSON）                                 */
/* ------------------------------------------------------------------ */

/**
 * ApiPost 的参数行结构，取自它自己的 cURL/Postman 转换代码：
 * `{param_id, field_type, is_checked, key, value, not_null, description, schema}`。
 */
interface ApipostParam {
    param_id: string;
    field_type: string;
    is_checked: number;
    key: string;
    value: string;
    not_null: number;
    description: string;
    schema: { type: string };
}

function apipostParam(
    key: string,
    value: string,
    scope: string,
    index: number,
): ApipostParam {
    return {
        param_id: `${scope}_${index + 1}`,
        field_type: "string",
        is_checked: 1,
        key,
        value,
        not_null: 1,
        description: "",
        schema: { type: "string" },
    };
}

function apipostParams(
    list: ExportHeader[],
    scope: string,
): ApipostParam[] {
    return list.map((p, index) =>
        apipostParam(p.name, p.value, scope, index),
    );
}

/** ApiPost 的 auth 面板字段齐全时不会被当成“未设置”，这里给一份空骨架。 */
function apipostAuth() {
    return {
        type: "inherit",
        kv: { key: "", value: "", in: "header" },
        bearer: { key: "" },
        basic: { username: "", password: "" },
        digest: {
            username: "",
            password: "",
            realm: "",
            nonce: "",
            algorithm: "MD5",
            qop: "",
            nc: "",
            cnonce: "",
            opaque: "",
            disableRetryRequest: false,
        },
        hawk: {
            authId: "",
            authKey: "",
            algorithm: "",
            user: "",
            nonce: "",
            extraData: "",
            delegation: "",
            timestamp: "",
            includePayloadHash: false,
        },
        awsv4: {
            accessKey: "",
            secretKey: "",
            region: "",
            service: "",
            sessionToken: "",
            addAuthDataToQuery: false,
        },
        ntlm: {
            username: "",
            password: "",
            domain: "",
            workstation: "",
            disableRetryRequest: false,
        },
        edgegrid: {
            accessToken: "",
            clientToken: "",
            clientSecret: "",
            nonce: "",
            timestamp: "",
            baseURi: "",
            headersToSign: "",
        },
        oauth1: {
            consumerKey: "",
            consumerSecret: "",
            signatureMethod: "",
            addEmptyParamsToSign: false,
            includeBodyHash: false,
            addParamsToHeader: false,
            disableHeaderEncoding: false,
            realm: "",
            version: "",
            nonce: "",
            timestamp: "",
            verifier: "",
            callback: "",
            tokenSecret: "",
            token: "",
        },
        jwt: {
            addTokenTo: "header",
            algorithm: "HS256",
            secret: "",
            isSecretBase64Encoded: false,
            payload: "",
            headerPrefix: "Bearer",
            queryParamKey: "token",
            header: "",
        },
        asap: {
            alg: "HS256",
            iss: "",
            aud: "",
            kid: "",
            privateKey: "",
            sub: "",
            claims: "",
            exp: "",
        },
    };
}

function apipostBody(r: ExportableRequest, scope: string) {
    if (!r.requestBody) {
        return {
            mode: "none",
            parameter: [],
            raw: "",
            raw_parameter: [],
            raw_schema: { type: "object" },
            binary: null,
        };
    }

    const form = isFormMime(r.requestMimeType)
        ? parseFormBody(r.requestBody)
        : null;

    return {
        mode: isJsonMime(r.requestMimeType)
            ? "json"
            : form
              ? "urlencoded"
              : "raw",
        parameter: form ? apipostParams(form, scope) : [],
        // raw 模式（text/xml、text/plain 等）的内容同样放在 raw 里，只把表单
        // 拆成参数行；否则非 JSON 的请求体导入后会变成空 body。
        raw: form ? "" : r.requestBody,
        raw_parameter: [],
        raw_schema: { type: "object" },
        binary: null,
    };
}

/**
 * 响应示例。
 *
 * ApiPost 单机版把示例存成 `response: { example: [...], is_check_result }`，
 * 每条示例带 `expect`（状态码、内容类型、名称、默认标记）和 `raw`。
 * 抓到的响应体直接当示例内容，导入后能在“响应示例”标签里直接看到。
 */
function apipostResponse(r: ExportableRequest) {
    if (!hasResponse(r)) {
        return { example: [], is_check_result: 1 };
    }

    const name = r.status
        ? `${r.status} ${r.statusText ?? ""}`.trim()
        : "Captured response";

    return {
        example: [
            {
                example_id: "1",
                expect: {
                    code: String(r.status ?? 200),
                    content_type: isJsonMime(r.responseMimeType ?? "")
                        ? "json"
                        : "text",
                    is_default: 1,
                    mock: "",
                    name,
                    schema: { type: "object" },
                    verify_type: "schema",
                },
                raw: r.responseBody ?? "",
                raw_parameter: [],
            },
        ],
        is_check_result: 1,
    };
}

function apipostApiItem(r: ExportableRequest, index: number) {
    const scope = `api_${index + 1}`;
    const url = parseUrl(r.url);
    const headers = cleanHeaders(r.requestHeaders);
    const cookies = parseCookies(r.requestHeaders);

    return {
        target_id: scope,
        target_type: "api",
        parent_id: "0",
        name: `${r.method} ${requestPath(r.url)}`,
        version: 0,
        sort: (index + 1) * 1000,
        description: requestSummary(r).description,
        method: r.method,
        url: r.url,
        mark_id: "",
        protocol: "http/1.1",
        request: {
            header: { parameter: apipostParams(headers, `${scope}_h`) },
            query: { parameter: apipostParams(url.query, `${scope}_q`) },
            restful: { parameter: [] },
            cookie: { parameter: apipostParams(cookies, `${scope}_c`) },
            body: apipostBody(r, `${scope}_b`),
            auth: apipostAuth(),
            pre_tasks: [],
            post_tasks: [],
        },
        response: apipostResponse(r),
        attribute_info: {},
        tags: [],
        is_force: 0,
    };
}

const apipostTarget: ExportTarget = {
    id: "apipost",
    label: "ApiPost",
    icon: "/apipost.svg",
    filenameSuffix: ".apipost_collection.json",
    collectionName: (requests) =>
        requests.length === 1
            ? `Request: ${requests[0]?.method ?? "GET"}`
            : `Omniext Network Capture (${requests.length} requests)`,
    build: (requests, collectionName) =>
        JSON.stringify(
            {
                project_id: "0",
                name: collectionName,
                intro: "",
                global: {
                    envs: [],
                    servers: [],
                    global_vars: {},
                    global_param: {},
                    codes: [],
                    marks: [],
                    attributes: [],
                    mock_custom_rules: [],
                    db_link: [],
                    describe_library: [],
                    custom_func: [],
                },
                models: [],
                apis: requests.map(apipostApiItem),
                samples: [],
                automated_testings: [],
            },
            null,
            "\t",
        ),
};

/**
 * 所有可用的导出目标；第一项是默认目标。
 * 新增 ApiFox 等软件时在这里追加即可。
 */
export const EXPORT_TARGETS: readonly ExportTarget[] = [postmanTarget, apipostTarget];
