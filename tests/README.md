# ブラウザー起動テスト

Chromium と WebKit で、未ログインのタイムラインが開くことを確認します。別のブラウザー状態では、合成アカウントで実際の外観設定を開き、Modern Style に切り替えます。ページを再読み込みしても選択とスタイルが残り、狭い画面では下部にメニューが収まることを確認します。実際の `index.html`、初期化コード、Nyaitter.js を読み込み、API にはテスト用の応答を返します。サーバーやアカウントは不要です。

## 実行

Python 3.10 以上の環境で、初回だけブラウザーを準備します。

```sh
python3 -m pip install 'playwright>=1.62,<2'
python3 -m playwright install chromium webkit
```

Client リポジトリのルートで実行します。

```sh
python3 tests/browser_smoke.py --sdk ../Nyaitter.js/dist/nyaitter.js
```

- Nyaitter.js のブラウザー用ファイルがなければ、Nyaitter.js リポジトリで依存関係をインストールして `npm run build:browser` を実行します。
- Client の `nap_modules/nyaitter/nyaitter.js/dist/nyaitter.js` がある場合、`--sdk` は不要です。
- 片方だけ確認するには `--browser chromium` または `--browser webkit` を指定します。既存の実行ファイルは `CHROMIUM_PATH`、`WEBKIT_PATH` で指定できます。
- Linux でブラウザーの起動に必要なライブラリがなければ、`python3 -m playwright install-deps chromium webkit` で準備できます。

仮想のサブパスで起動し、外部通信を遮断します。サービスワーカーは無効にしており、NAP の配布・更新、NyaitterUI や記法ライブラリの描画、実サーバーとの接続はこのテストの対象外です。

## Modern Style のガラス描画を追加で確認する

WebKit 向けの Modern Style 修正を含む Client の作業ツリーでだけ、次を実行します。明るいテーマと暗いテーマ、広い画面と狭い画面で、WebKit の半透明の背景と Chromium のガラス効果を確認します。修正前の main では、このオプションを付けずに起動テストを実行してください。

```sh
python3 tests/browser_smoke.py --sdk ../Nyaitter.js/dist/nyaitter.js --check-modern-glass
```
