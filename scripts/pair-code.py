#!/usr/bin/env python3
"""Issue a tester-huester pairing code directly into the hub vault."""

import argparse
import json
import os
import re
import shlex
import subprocess
import sys
import tempfile
from datetime import datetime
from http.client import HTTPException
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import HTTPRedirectHandler, Request, build_opener
from zoneinfo import ZoneInfo

BUDAPEST = ZoneInfo("Europe/Budapest")
HUB = "/opt/agent-hub/hub/tools/hub_secrets.py"
ERRORS = {
    "unauthorized": "Нужен ключ записи проекта.",
    "bad_project_key": "Ключ записи проекта отклонён.",
    "unknown_user": "Пользователь не найден.",
    "not_your_user": "Пользователь не входит в проект.",
    "inactive_user": "Пользователь отключён.",
    "ambiguous_name": "Имя неоднозначно. Укажите ID из --list.",
}


def credentials(project_dir):
    try:
        config = json.loads((Path.home() / ".claude.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        raise RuntimeError("Не удалось прочитать ~/.claude.json.") from None

    def server_env(scope):
        return scope.get("mcpServers", {}).get("tester-huester", {}).get("env", {})

    local = server_env(config.get("projects", {}).get(str(project_dir), {}))
    collector = local.get("TH_COLLECTOR")
    key = local.get("TH_INGEST_KEY")
    if not collector or not key:
        shared = server_env(config)
        agent = local.get("TH_AGENT")
        if (
            not isinstance(agent, str)
            or not agent.strip()
            or agent != shared.get("TH_AGENT")
        ):
            raise RuntimeError(
                "У проекта нет TH_COLLECTOR или TH_INGEST_KEY. "
                "Для общей настройки нужен совпадающий TH_AGENT."
            )
        # A partial override must never send a key to another collector.
        shared_url = shared.get("TH_COLLECTOR")
        shared_key = shared.get("TH_INGEST_KEY")
        if collector and shared_url and collector.rstrip("/") != shared_url.rstrip("/"):
            raise RuntimeError("У проекта и общей настройки разные TH_COLLECTOR.")
        if key and shared_key and key != shared_key:
            raise RuntimeError("У проекта и общей настройки разные TH_INGEST_KEY.")
        collector = collector or shared_url
        key = key or shared_key
    if not collector or not key:
        raise RuntimeError(
            "В настройках tester-huester нужны TH_COLLECTOR и TH_INGEST_KEY."
        )
    if not collector.startswith(("https://", "http://")):
        raise RuntimeError("Неверный адрес TH_COLLECTOR.")
    return collector.rstrip("/") + "/api/browser/code", key


class NoRedirect(HTTPRedirectHandler):
    # Never forward the project key to a redirect target.
    def redirect_request(self, *args):
        return None


def request(url, key, body=None):
    req = Request(
        url,
        data=json.dumps(body).encode() if body is not None else None,
        headers={
            "User-Agent": "tester-huester-pair-code/1.0",
            "Content-Type": "application/json",
            "x-ingest-key": key,
        },
    )
    try:
        with build_opener(NoRedirect).open(req, timeout=20) as response:
            result = json.load(response)
    except HTTPError as exc:
        # Neither the response body nor exception text is safe for the terminal.
        with exc:
            try:
                error = json.load(exc).get("error")
            except (ValueError, AttributeError):
                error = None
        message = ERRORS.get(error, "") if isinstance(error, str) else ""
        raise RuntimeError(f"Ошибка HTTP {exc.code}. {message}".strip()) from None
    except (OSError, HTTPException, ValueError):
        raise RuntimeError("Не удалось получить ответ от tester-huester.") from None
    if result.get("ok") is not True:
        raise RuntimeError("Запрос отклонён tester-huester.")
    return result


def local_time(ms):
    return datetime.fromtimestamp(ms / 1000, BUDAPEST)


def list_users(users):
    print("Имя\tАктивен\tБраузеры\tКод до (Europe/Budapest)\tID")
    for user in users:
        until = (
            local_time(user["codeExpires"]).strftime("%H:%M")
            if user["codeLive"]
            else "—"
        )
        active = "да" if user["active"] else "нет"
        print(user["name"], active, user["browsers"], until, user["id"], sep="\t")


def store_code(result, secret, session):
    name = result["user"]["name"]
    code = result["code"]
    until = local_time(result["expires"]).strftime("%d.%m %H:%M")
    if not re.fullmatch(r"[A-Z0-9]{8}", code) or code in name or code in secret:
        raise RuntimeError("Некорректный ответ при выпуске кода.")
    today = datetime.now(BUDAPEST).strftime("%d.%m.%Y")
    note = f"Код подключения расширения tester-huester для {name}, выпущен {today}, одноразовый, 24 ч"
    override = os.environ.get("PAIR_CODE_SECRETS_CMD")
    cmd = shlex.split(override) if override else ["python3", HUB]
    if len(cmd) == 1 and cmd[0].endswith(".py"):
        cmd.insert(0, "python3")

    try:
        # NamedTemporaryFile uses 0600 and unlinks on context exit, including subprocess errors.
        with tempfile.NamedTemporaryFile(mode="w", encoding="ascii") as tmp:
            tmp.write(code)
            tmp.flush()
            subprocess.run(
                [
                    *cmd,
                    "put",
                    secret,
                    "--from-file",
                    tmp.name,
                    "--note",
                    note,
                    "--session",
                    session,
                ],
                stdin=subprocess.DEVNULL,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                timeout=60,
                check=True,
            )
    except (OSError, subprocess.SubprocessError):
        raise RuntimeError(
            "Код выпущен, но запись в хранилище не подтверждена."
        ) from None
    print(f"{name}, код в хранилище {secret}, действует до {until} (Будапешт)")


def main():
    parser = argparse.ArgumentParser(
        description="Код подключения расширения tester-huester"
    )
    parser.add_argument("--project-dir", required=True, type=Path)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--list", action="store_true")
    mode.add_argument("--user", help="Имя или ID пользователя")
    parser.add_argument("--secret", help="Имя секрета в хранилище")
    parser.add_argument("--session", help="ID диалога в хабе")
    parser.add_argument(
        "--print-json",
        action="store_true",
        help="Код в stdout вместо хранилища: только для кнопки кабинета в хабе",
    )
    args = parser.parse_args()
    if not args.project_dir.is_absolute():
        parser.error("--project-dir требует абсолютный путь")
    if args.print_json:
        if args.list or args.secret is not None or args.session is not None:
            parser.error("--print-json работает только с --user")
    elif args.list:
        if args.secret is not None or args.session is not None:
            parser.error("--list не требует --secret и --session")
    elif not all(
        value and value.strip() for value in (args.user, args.secret, args.session)
    ):
        parser.error("для выпуска нужны --user, --secret и --session")

    url, key = credentials(args.project_dir)
    if args.list:
        list_users(request(url, key)["users"])
    else:
        user = args.user.strip()
        is_id = re.fullmatch(
            r"[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}", user, re.IGNORECASE
        )
        body = {"userId": user.lower()} if is_id else {"name": user}
        result = request(url, key, body)
        if args.print_json:
            print(json.dumps({"code": result["code"], "expires": result["expires"]}))
        else:
            store_code(result, args.secret, args.session)


if __name__ == "__main__":
    try:
        main()
    except RuntimeError as err:
        sys.exit(str(err))
    except (AttributeError, KeyError, TypeError, ValueError, OSError, OverflowError):
        sys.exit("Проверьте настройки tester-huester и формат ответа коллектора.")
