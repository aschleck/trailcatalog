package(default_visibility = ["//java/lat/trails:internal"])

load("//build_defs:ts.bzl", "esbuild_binary", "tc_ts_project", "ts_project")
load("@aspect_rules_js//js:defs.bzl", "js_binary", "js_run_binary")

js_binary(
    name = "runner",
    data = [
        ":frontend",
        "//:package_json",
    ],
    entry_point = ":frontend_entry",
    node_options = [
        "--enable-source-maps",
    ],
)

esbuild_binary(
    name = "frontend",
    entry_point = "server.ts",
    minify = False,
    platform = "node",
    deps = [
        ":css",
        ":ts",
    ],
)

genrule(
    name = "assets",
    srcs = ["//java/lat/trails:static"],
    outs = ["assets.ts"],
    cmd = "$(execpath //py:static_prefix) $@ /static $(SRCS)",
    tools = ["//py:static_prefix"],
)

js_binary(
    name = "app_page_writer",
    data = [
        ":app_page_bundle",
        "//:package_json",
    ],
    entry_point = ":app_page_bundle_entry",
)

js_run_binary(
    name = "app_page",
    stdout = "index.html",
    tool = ":app_page_writer",
    # The iOS app builds this under an iOS target platform, and hoisting the tool's runfiles
    # builds it for the target, where there is no Node toolchain.
    use_execroot_entry_point = False,
)

esbuild_binary(
    name = "app_page_bundle",
    entry_point = "app_page.ts",
    minify = False,
    platform = "node",
    deps = [":page"],
)

ts_project(
    name = "page",
    srcs = [
        "app_page.ts",
        "page.ts",
    ],
)

tc_ts_project(
    name = "ts",
    srcs = glob(
        ["*.ts"],
        exclude = [
            "app_page.ts",
            "page.ts",
        ],
    ) + [":assets"],
    css_deps = [
        "//java/lat/trails/client:css",
    ],
    deps = [
        ":page",
        "//:node_modules/@fastify/cookie",
        "//:node_modules/@fastify/reply-from",
        "//:node_modules/fastify",
        "//:node_modules/openid-client",
        "//:node_modules/postgres",
        "//java/lat/trails/client:ts",
        "//java/lat/trails/client/account",
        "//java/lat/trails/client/login",
        "//java/lat/trails/wire:wire-ts",
        "@dev_april_corgi//js/common",
        "@dev_april_corgi//js/server",
    ],
)
