"""Offline end-to-end checks for the public installer."""
import os
import pty
import select
import shutil
import time
from pathlib import Path
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parent


class InstallerConfirmationTests(unittest.TestCase):
    def test_piped_script_reads_confirmation_from_terminal(self):
        source = (ROOT / 'install.sh').read_text()
        confirm = source[source.index('confirm() ('):source.index('\n)\n', source.index('confirm() (')) + 2]
        for answer, expected in [('y', 'accepted'), ('', 'accepted'), ('n', 'declined')]:
            with self.subTest(answer=answer):
                pid, terminal = pty.fork()
                if pid == 0:
                    script = confirm + '\nif confirm "Install prerequisites?"; then echo accepted; else echo declined; fi </dev/null\n'
                    result = subprocess.run(['bash', '-s'], input=script, text=True)
                    os._exit(result.returncode)
                output = b''
                sent = False
                try:
                    deadline = time.monotonic() + 5
                    poller = select.poll()
                    poller.register(terminal, select.POLLIN)
                    while time.monotonic() < deadline:
                        if not poller.poll(100):
                            continue
                        try:
                            chunk = os.read(terminal, 4096)
                        except OSError:
                            break
                        if not chunk:
                            break
                        output += chunk
                        if b'[Y/n]' in output and not sent:
                            os.write(terminal, (answer + '\n').encode())
                            sent = True
                        if expected.encode() in output:
                            break
                    self.assertTrue(sent, output)
                    self.assertIn(expected.encode(), output)
                finally:
                    os.close(terminal)
                    # Ensure a failed prompt cannot leave a waiting child behind.
                    try:
                        os.kill(pid, 9)
                    except ProcessLookupError:
                        pass
                    os.waitpid(pid, 0)


class InstallerTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.home = Path(self.tmp.name)
        self.bin = self.home / 'custom bin'
        self.bin.mkdir()
        self.cli = self.bin / 'agentsquid'
        self.old = self.home / 'venvs/agentsquid/bin/agentsquid'
        self.env = dict(HOME=str(self.home), PATH=f'{self.home}:/usr/bin:/bin')
        self.executable(self.home / 'rsync', 'exit 0')
        self.executable(self.home / 'ps', 'exit 0')
        self.executable(self.home / 'uv', '''
echo "$*" >> "$HOME/calls"
case "$1 $2" in
  "python find")
    if [[ "$*" == *--no-managed-python* ]]; then
      echo "$HOME/system python"
    else
      [[ -z "$SYSTEM_ONLY" ]] || exit 1
      echo "$HOME/managed python"
    fi ;;
  "tool dir") if [[ "$3" == --bin ]]; then echo "$HOME/custom bin"; else echo "$HOME/tools"; fi ;;
  "tool install")
    if [[ "$3" == --help ]]; then echo "${FLAGS:---prerelease-package}"; exit 0; fi
    echo 'Installed 42 packages in 2s' >&2
    echo ' + example-dependency==1.0' >&2
    [[ -z "$FAIL" ]] || { echo 'error: download failed' >&2; exit 1; }
    app="$HOME/tools/agentsquid"
    mkdir -p "$app/bin"
    touch "$app/uv-receipt.toml"
    cp "$HOME/demo" "$app/bin/agentsquid"
    ln -s "$app/bin/agentsquid" "$HOME/custom bin/agentsquid" || exit 1 ;;
esac
''')
        self.executable(self.home / 'managed python', 'exit 0')
        self.executable(self.home / 'demo', 'echo "cli $*"')
        self.executable(self.home / 'pipx', 'echo "$HOME/venvs"')

    def executable(self, path, body):
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text('#!/bin/bash\n' + body + '\n')
        path.chmod(0o755)

    def install(self, *args, success=True):
        result = subprocess.run(['/bin/bash', '-s', '--', *args], env=self.env,
                                input=(ROOT / 'install.sh').read_text(), capture_output=True,
                                text=True, start_new_session=True, timeout=30)
        self.assertEqual(result.returncode == 0, success, result.stdout + result.stderr)
        return result.stdout + result.stderr

    def legacy(self):
        self.executable(self.old, 'exit 99')
        self.cli.symlink_to(self.old)

    def test_truncated_pipe_does_not_begin_migration(self):
        self.legacy()
        source = (ROOT / 'install.sh').read_text()
        partial = source[:source.index('[[ -x "$installed"')]
        result = subprocess.run(['/bin/bash', '-s'], input=partial, env=self.env,
                                text=True, capture_output=True, timeout=10, start_new_session=True)
        self.assertNotEqual(result.returncode, 0)
        self.assertFalse((self.home / 'calls').exists())
        self.assertTrue(self.cli.samefile(self.old))

    def test_child_cannot_read_installer_input(self):
        self.executable(self.home / 'demo', 'if read -r line; then exit 1; fi; echo "cli $*"')
        self.assertIn('cli start', self.install())

    def test_install_progress(self):
        output = self.install()
        self.assertNotIn('cli stop', output)
        for phase in ('[1/3] Checking', '[2/3] Installing', '[3/3] Starting', 'cli start'):
            self.assertIn(phase, output)
        self.assertNotIn('example-dependency', output)
        self.assertNotIn('Installed 42 packages', output)

    def test_verbose_install(self):
        output = self.install('--verbose')
        self.assertIn('example-dependency', output)
        self.assertIn('cli start', output)

    def test_install_error_visible(self):
        self.env['FAIL'] = '1'
        output = self.install(success=False)
        self.assertIn('error: download failed', output)
        self.assertNotIn('[3/3]', output)

    def test_migration(self):
        self.legacy()
        self.assertIn('cli stop\ncli start', self.install())
        self.assertTrue(self.old.exists())
        self.assertFalse(self.cli.samefile(self.old))

    def test_broken_pipx_migrates_using_receipt(self):
        self.legacy()
        self.executable(self.home / 'pipx', 'exit 1')
        (self.old.parents[1] / 'pipx_metadata.json').write_text('{}')
        self.assertIn('cli stop\ncli start', self.install())
        self.assertTrue(self.old.exists())
        self.assertFalse(self.cli.samefile(self.old))

    def test_changed_pipx_home_migrates_verified_shortcut(self):
        self.legacy()
        self.executable(self.home / 'pipx', 'echo "$HOME/other/venvs"')
        (self.old.parents[1] / 'pipx_metadata.json').write_text('{}')
        self.assertIn('cli stop\ncli start', self.install())
        self.assertTrue(self.old.exists())
        self.assertFalse(self.cli.samefile(self.old))

    def test_changed_pipx_home_rejects_unverified_shortcut(self):
        self.legacy()
        self.executable(self.home / 'pipx', 'echo "$HOME/other/venvs"')
        self.assertIn('Existing command', self.install(success=False))
        self.assertTrue(self.cli.samefile(self.old))

    def test_missing_pipx_restores_relative_link_on_failure(self):
        (self.home / 'pipx').unlink()
        # Keep a system-wide pipx out of this missing-command scenario.
        self.env['PATH'] = str(self.home)
        for name in ('readlink', 'mktemp', 'mv', 'rmdir', 'tail'):
            (self.home / name).symlink_to(shutil.which(name))
        self.executable(self.old, 'exit 99')
        (self.old.parents[1] / 'pipx_metadata.json').write_text('{}')
        target = os.path.relpath(self.old, self.bin)
        self.cli.symlink_to(target)
        self.env['FAIL'] = '1'
        self.assertIn('uv installation failed', self.install(success=False))
        self.assertEqual(os.readlink(self.cli), target)

    def test_broken_pipx_without_receipt_preserves_link(self):
        self.legacy()
        self.executable(self.home / 'pipx', 'exit 1')
        self.assertIn('Existing command', self.install(success=False))
        self.assertTrue(self.cli.samefile(self.old))

    def test_rollback(self):
        self.legacy()
        self.env['FAIL'] = '1'
        self.install(success=False)
        self.assertTrue(self.cli.samefile(self.old))

    def test_failed_start_explains_recovery(self):
        self.legacy()
        self.executable(self.home / 'demo', 'echo "cli $*"; [[ "$1" == stop ]]')
        output = self.install(success=False)
        self.assertIn('cli stop\ncli start', output)
        self.assertIn('Restored the previous shortcut', output)
        installed = self.home / 'tools/agentsquid/bin/agentsquid'
        self.assertIn(f'If stopped, retry with {installed} start', output)
        self.assertIn('Rerun the installer', output)
        self.assertTrue(self.cli.samefile(self.old))

    def test_failed_stop_restores_pipx_shortcut(self):
        self.legacy()
        self.executable(self.home / 'demo', 'echo "cli $*"; exit 1')
        output = self.install(success=False)
        self.assertIn('Could not stop', output)
        self.assertNotIn('cli start', output)
        self.assertIn(str(self.home / '.squid/logs/boot.log'), output)
        self.assertTrue(self.cli.samefile(self.old))

    def test_broken_managed_python_falls_back_to_system(self):
        self.executable(self.home / 'managed python', 'exit 1')
        self.executable(self.home / 'system python', 'exit 0')
        self.assertIn('cli start', self.install())
        calls = (self.home / 'calls').read_text()
        self.assertIn(f'--python {self.home}/system python', calls)
        self.assertNotIn('python install', calls)

    def test_broken_interpreters_leave_pipx_untouched(self):
        self.legacy()
        self.executable(self.home / 'managed python', 'exit 1')
        self.executable(self.home / 'system python', 'exit 1')
        self.assertIn('uv python install 3.13', self.install(success=False))
        self.assertTrue(self.cli.samefile(self.old))
        self.assertNotIn('tool install', (self.home / 'calls').read_text())

    def test_system_python_without_ensurepip(self):
        self.env['SYSTEM_ONLY'] = '1'
        self.executable(self.home / 'system python', """
[[ "$*" == *sqlite3* && "$*" == *ssl* && "$*" != *ensurepip* ]]
""")
        self.assertIn('cli start', self.install())
        calls = (self.home / 'calls').read_text()
        self.assertIn(f'--python {self.home}/system python', calls)
        self.assertNotIn('python install', calls)

    def test_incomplete_system_python_does_not_start_install(self):
        self.env['SYSTEM_ONLY'] = '1'
        self.executable(self.home / 'system python', 'exit 1')
        self.assertIn('uv python install 3.13', self.install(success=False))
        self.assertNotIn('tool install', (self.home / 'calls').read_text())

    def test_no_python_without_terminal(self):
        self.executable(self.home / 'uv', '[[ "$1" == --version ]]')
        self.assertIn('uv python install 3.13', self.install(success=False))

    def test_unrelated_dangling_link_is_preserved(self):
        other = self.home / 'other/agentsquid'
        self.cli.symlink_to(other)
        self.assertIn('Existing command', self.install(success=False))
        self.assertEqual(os.readlink(self.cli), str(other))

    def test_missing_pipx_target_is_replaced(self):
        self.cli.symlink_to(self.old)
        self.assertIn('cli stop\ncli start', self.install())
        self.assertTrue(self.cli.exists())

    def test_missing_relative_pipx_target_is_replaced(self):
        import sys
        (self.home / 'managed python').unlink()
        (self.home / 'managed python').symlink_to(sys.executable)
        self.cli.symlink_to(os.path.relpath(self.old, self.bin))
        self.assertIn('cli stop\ncli start', self.install())
        self.assertTrue(self.cli.exists())

    def test_missing_pipx_target_is_restored_on_failure(self):
        self.cli.symlink_to(self.old)
        self.env['FAIL'] = '1'
        self.install(success=False)
        self.assertEqual(os.readlink(self.cli), str(self.old))

    def test_conflict(self):
        self.executable(self.cli, 'exit 98')
        self.install(success=False)
        self.assertIn('exit 98', self.cli.read_text())

    def test_start_and_shadow(self):
        self.executable(self.home / 'agentsquid', 'exit 99')
        self.assertIn('cli start', self.install('--rc'))
        self.assertIn('--prerelease-package agentsquid=allow', (self.home / 'calls').read_text())

    def test_legacy_uv_limits_prereleases_to_agentsquid(self):
        self.env['FLAGS'] = '--prerelease'
        self.assertIn('cli start', self.install('--pre'))
        calls = (self.home / 'calls').read_text()
        self.assertIn('--prerelease explicit agentsquid>=0.dev0', calls)
        self.assertNotIn('--prerelease allow', calls)

    def test_broken_uv_uses_working_local_copy_for_install_and_start(self):
        local_bin = self.home / '.local/bin'
        local_bin.mkdir(parents=True)
        (self.home / 'uv').rename(local_bin / 'uv')
        self.executable(self.home / 'uv', 'exit 127')
        self.executable(self.home / 'demo', 'uv --version || exit 1; echo "cli $*"')
        output = self.install()
        self.assertIn(f'Using {local_bin}/uv', output)
        self.assertIn('cli start', output)

    def test_broken_uv_preserves_legacy_shortcut(self):
        self.legacy()
        self.executable(self.home / 'uv', 'exit 127')
        self.assertIn(f'Cannot run {self.home}/uv', self.install(success=False))
        self.assertTrue(self.cli.samefile(self.old))

    def missing_rsync(self):
        (self.home / 'rsync').unlink()
        self.env['PATH'] = str(self.home)
        (self.home / 'tail').symlink_to(shutil.which('tail'))
        self.executable(self.home / 'sudo', 'exec "$@"')
        self.executable(self.home / 'apt-get', 'echo "$*" > "$HOME/apt-call"')

    def test_missing_rsync_without_terminal_preserves_shortcut(self):
        self.legacy()
        self.missing_rsync()
        self.assertIn('apt-get install -y rsync', self.install(success=False))
        self.assertFalse((self.home / 'apt-call').exists())
        self.assertFalse((self.home / 'calls').exists())
        self.assertTrue(self.cli.samefile(self.old))

    def test_missing_or_incompatible_ps(self):
        self.missing_rsync()
        (self.home / 'ps').unlink()
        self.assertIn('apt-get install -y rsync procps', self.install(success=False))
        self.executable(self.home / 'rsync', 'exit 0')
        self.executable(self.home / 'ps', 'exit 1')
        self.assertIn('apt-get install -y procps', self.install(success=False))

    def test_confirmed_rsync_install_checks_result(self):
        self.missing_rsync()
        source = (ROOT / 'install.sh').read_text()
        helper = source[:source.index('# Parse the whole setup')]
        script = helper + 'confirm() { return 0; }\nensure_system_tools\n'
        for installed in (False, True):
            for code in (0, 100):
                with self.subTest(installed=installed, code=code):
                    (self.home / 'rsync').unlink(missing_ok=True)
                    body = 'echo "$*" > "$HOME/apt-call"; echo unpacking; echo detail{1..5} | /usr/bin/tr " " "\\n"'
                    if installed:
                        body += '; /bin/ln -s /bin/bash "$HOME/rsync"'
                    self.executable(self.home / 'apt-get', f'{body}; exit {code}')
                    result = subprocess.run(['/bin/bash', '-c', script], env=self.env,
                                            capture_output=True, text=True, timeout=10)
                    self.assertEqual(result.returncode == 0, installed, result.stderr)
                    self.assertNotIn('unpacking', result.stderr + result.stdout)
                    self.assertEqual('detail5' in result.stderr, code != 0)
                    self.assertEqual('Warning: apt-get' in result.stderr, installed and code != 0)
                    self.assertEqual((self.home / 'apt-call').read_text().strip(), 'install -y rsync')

    def test_missing_uv_without_terminal(self):
        (self.home / 'uv').unlink()
        self.env['PATH'] = str(self.home)
        self.assertIn('Install uv', self.install(success=False))

    def test_reject_selectors(self):
        for args in (['--version', '1.*'], ['--version=1,!=1.1'], ['--version'], ['--unknown']):
            self.install(*args, success=False)
        self.assertFalse((self.home / 'calls').exists())

    def prepare_real_uv(self):
        import zipfile
        uv = os.environ['TEST_UV']
        (self.home / 'uv').unlink()
        (self.home / 'uv').symlink_to(uv)
        self.env.update(UV_PYTHON_INSTALL_DIR=subprocess.check_output(
            [uv, 'python', 'dir'], text=True).strip(),
            UV_OFFLINE='1', UV_NO_INDEX='1', UV_FIND_LINKS=str(self.home),
            UV_TOOL_BIN_DIR=str(self.bin), UV_TOOL_DIR=str(self.home / 'tools'))
        for version in ('1.0', '1.1', '1.2rc1'):
            base = f'agentsquid-{version}.dist-info/'
            with zipfile.ZipFile(self.home / f'agentsquid-{version}-py3-none-any.whl', 'w') as wheel:
                wheel.writestr('demo.py', """import os, sys, importlib.metadata as m
def main():
    print("fixture", m.version("agentsquid"), sys.argv[1])
    return int(os.environ.get("FAIL_START", "0")) if sys.argv[1] == "start" else 0
""")
                wheel.writestr(base+'WHEEL', 'Wheel-Version: 1.0\nRoot-Is-Purelib: true\nTag: py3-none-any\n')
                wheel.writestr(base+'METADATA', f'Metadata-Version: 2.1\nName: agentsquid\nVersion: {version}\n')
                wheel.writestr(base+'entry_points.txt', '[console_scripts]\nagentsquid = demo:main\n')
                wheel.writestr(base+'RECORD', ''.join(n+',,\n' for n in wheel.namelist()+[base+'RECORD']))
        return uv

    @unittest.skipUnless(os.environ.get('TEST_UV'), 'set TEST_UV to an absolute uv executable')
    def test_real_uv_retry_after_failed_migration(self):
        self.prepare_real_uv()
        self.legacy()
        self.env['FAIL_START'] = '1'
        self.assertIn('fixture 1.1 stop\nfixture 1.1 start', self.install(success=False))
        self.assertTrue(self.cli.samefile(self.old))
        self.assertTrue((self.home / 'tools/agentsquid/uv-receipt.toml').is_file())
        del self.env['FAIL_START']
        self.assertIn('fixture 1.1 stop\nfixture 1.1 start', self.install())
        self.assertTrue(self.cli.samefile(self.home / 'tools/agentsquid/bin/agentsquid'))
        self.assertTrue(self.old.exists())
        self.assertFalse(list(self.bin.glob('.agentsquid-migration.*')))

    @unittest.skipUnless(os.environ.get('TEST_UV'), 'set TEST_UV to an absolute uv executable')
    def test_real_uv_offline(self):
        uv = self.prepare_real_uv()
        self.assertIn('fixture 1.0 start', self.install('--version', '1.0'))
        self.assertIn('fixture 1.1 stop\nfixture 1.1 start', self.install())
        self.assertIn('fixture 1.2rc1 stop\nfixture 1.2rc1 start', self.install('--pre'))
        self.assertIn('fixture 1.1 stop\nfixture 1.1 start', self.install())
        self.assertIn('fixture 1.0 stop\nfixture 1.0 start', self.install('--version=1.0'))
        self.assertIn('fixture 1.2rc1 stop\nfixture 1.2rc1 start', self.install('--version=1.2rc1'))
        # The Settings command must remove a pin, unlike plain tool upgrade.
        for pin in ('1.0', '1.2rc1'):
            self.install('--version=' + pin)
            subprocess.run([uv, 'tool', 'install', '--reinstall-package', 'agentsquid',
                            '--prerelease', 'disallow', 'agentsquid@latest'], env=self.env,
                           check=True, capture_output=True, timeout=30)
            output = subprocess.check_output([self.cli, 'check'], env=self.env, text=True)
            self.assertIn('fixture 1.1 check', output)
            receipt = (self.home / 'tools/agentsquid/uv-receipt.toml').read_text()
            self.assertNotIn('specifier = "==', receipt)
        # A shortcut alone also identifies an interrupted uv installation.
        (self.home / 'tools/agentsquid/uv-receipt.toml').unlink()
        self.assertIn('fixture 1.1 stop\nfixture 1.1 start', self.install())

        # A running tool may outlive both its receipt and its shortcut.
        self.cli.unlink()
        (self.home / 'tools/agentsquid/uv-receipt.toml').unlink()
        self.assertIn('fixture 1.1 stop\nfixture 1.1 start', self.install())

        # An interrupted upgrade can leave a valid receipt and dangling shortcut.
        (self.home / 'tools/agentsquid/bin/agentsquid').unlink()
        self.assertTrue(self.cli.is_symlink())
        self.assertIn('fixture 1.1 stop\nfixture 1.1 start', self.install())

        # Simulate an offline host with Python on PATH but no managed installs.
        python = subprocess.check_output(
            [uv, 'python', 'find', '--system', '--managed-python', '--no-python-downloads', '>=3.10'],
            env=self.env, text=True).strip()
        (self.home / 'python3').symlink_to(python)
        self.env['UV_PYTHON_INSTALL_DIR'] = str(self.home / 'empty')
        self.assertIn('fixture 1.1 stop\nfixture 1.1 start', self.install())
