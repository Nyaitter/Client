import { CLIENT_VERSIONS_PATH, writeClientVersions } from './clientVersions.mjs';

const result = writeClientVersions(process.cwd());
if (!result) {
    console.error(`${CLIENT_VERSIONS_PATH} を更新できませんでした。`);
    process.exitCode = 1;
} else {
    console.log(`${CLIENT_VERSIONS_PATH} を${result.changed ? '更新しました' : '更新済みです'}。`);
}
