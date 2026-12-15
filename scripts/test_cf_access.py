"""Tests for the Cloudflare Access browser login defaults."""

import importlib.util
from pathlib import Path
import unittest
from unittest.mock import patch


spec = importlib.util.spec_from_file_location(
    "cf_access", Path(__file__).with_name("cf-access.py")
)
access = importlib.util.module_from_spec(spec)
spec.loader.exec_module(access)


class AccessLoginTests(unittest.TestCase):
    def provision(self, *flags):
        argv = ["cf-access.py", "--name", "test", "--domain", "test.example", "--email", "user@example.test", *flags]
        providers = [
            {"id": "account", "type": "cloudflare"},
            {"id": "email", "type": "onetimepin"},
            {"id": "unrelated", "type": "google"},
        ]
        with (
            patch("sys.argv", argv),
            patch.dict("os.environ", {"CLOUDFLARE_ACCOUNT_ID": "account-id"}),
            patch.object(access, "api_token", return_value="fake-token"),
            patch.object(access.httpx, "Client"),
            patch.object(access, "unwrap", side_effect=[providers, []]),
            patch.object(access, "upsert") as upsert,
        ):
            access.main()
        return upsert.call_args.args[3]

    def test_default_offers_both_sign_in_methods_for_one_month(self):
        app = self.provision()
        self.assertEqual(app["allowed_idps"], ["account", "email"])
        self.assertFalse(app["auto_redirect_to_identity"])
        self.assertEqual(app["session_duration"], "730h")

    def test_explicit_single_provider_keeps_automatic_redirect(self):
        app = self.provision("--idp", "onetimepin")
        self.assertEqual(app["allowed_idps"], ["email"])
        self.assertTrue(app["auto_redirect_to_identity"])

    def test_provider_order_does_not_trigger_an_update(self):
        app = self.provision()
        self.assertFalse(access.drifted(app, {**app, "allowed_idps": ["email", "account"]}))

    def test_asset_bypass_stays_limited_to_pwa_paths(self):
        app = self.provision("--pwa")
        self.assertEqual(app["allowed_idps"], ["account", "email"])
        self.assertEqual(
            [d["uri"] for d in app["destinations"]],
            ["test.example" + path for path in access.PWA_PUBLIC_PATHS],
        )
        policy, = app["policies"]
        self.assertEqual(policy["decision"], "bypass")
        self.assertEqual(policy["include"], [{"everyone": {}}])

    def test_old_browser_settings_require_reconciliation(self):
        app = self.provision()
        for change in ({"allowed_idps": ["account"]}, {"auto_redirect_to_identity": True},
                       {"session_duration": "24h"}):
            with self.subTest(change=change):
                self.assertTrue(access.drifted(app, {**app, **change}))


if __name__ == "__main__":
    unittest.main()
