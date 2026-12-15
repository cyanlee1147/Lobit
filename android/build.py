import os, pathlib, shutil, subprocess, tempfile, zipfile

root = pathlib.Path(__file__).resolve().parent
sdk = pathlib.Path(os.environ['ANDROID_SDK_ROOT'])
jdk = pathlib.Path(os.environ['JAVA_HOME']) / 'bin'
tools = sdk / 'build-tools' / '35.0.0'
android = sdk / 'platforms' / 'android-35' / 'android.jar'

def run(*args, env=None):
    subprocess.run([str(arg) for arg in args], check=True, env=env)

with tempfile.TemporaryDirectory(prefix='lobit-android-') as tmp:
    build = pathlib.Path(tmp)
    assets = build / 'assets'
    assets.mkdir()
    shutil.copyfile(root.parent / 'rabbit-knowledge.json', assets / 'rabbit-knowledge.json')
    resources = build / 'resources.zip'
    run(tools / 'aapt2.exe', 'compile', '--dir', root / 'res', '-o', resources)
    unsigned = build / 'unsigned.apk'
    generated = build / 'generated'
    generated.mkdir()
    run(tools / 'aapt2.exe', 'link', '-I', android, '--java', generated, '--manifest', root / 'AndroidManifest.xml',
        '-A', assets, '-o', unsigned, resources)
    classes = build / 'classes'
    classes.mkdir()
    run(jdk / 'javac.exe', '-encoding', 'UTF-8', '--release', '8', '-classpath', android,
        '-d', classes, *sorted((root / 'src').glob('*.java')), *sorted(generated.rglob('R.java')))
    run(jdk / 'java.exe', '-cp', tools / 'lib' / 'd8.jar', 'com.android.tools.r8.D8', '--release',
        '--min-api', '26', '--lib', android, '--output', build, *sorted(classes.rglob('*.class')))
    with zipfile.ZipFile(unsigned, 'a', compression=zipfile.ZIP_DEFLATED) as apk:
        apk.write(build / 'classes.dex', 'classes.dex')
    aligned = build / 'aligned.apk'
    run(tools / 'zipalign.exe', '-f', '4', unsigned, aligned)
    env = dict(os.environ)
    key = pathlib.Path(env['LOBIT_ANDROID_KEY'])
    if not key.exists():
        run(jdk / 'keytool.exe', '-genkeypair', '-storetype', 'PKCS12', '-keystore', key,
            '-storepass:env', 'LOBIT_ANDROID_KEY_PASSWORD', '-keyalg', 'RSA', '-keysize', '3072',
            '-validity', '10000', '-alias', 'lobit', '-dname', 'CN=Lobit Android', env=env)
    apksigner = (jdk / 'java.exe', '-jar', tools / 'lib' / 'apksigner.jar')
    output = root.parent / 'Lobit-Android.apk'
    run(*apksigner, 'sign', '--ks', key, '--ks-pass', 'env:LOBIT_ANDROID_KEY_PASSWORD',
        '--ks-key-alias', 'lobit', '--v4-signing-enabled', 'false', '--out', output, aligned, env=env)
    run(*apksigner, 'verify', '--verbose', output)
    run(tools / 'aapt2.exe', 'dump', 'badging', output)
