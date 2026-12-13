@echo off
chcp 65001 nul
cd d Ehelloalbum

echo ======================================
echo 正在添加全部变更...
echo ======================================
git add .

set p msg=请输入本次更新备注：
git commit -m %msg%

echo.
echo ======================================
echo 正在推送到 GitHub...
echo ======================================
git push

echo.
echo 推送完成，按任意键关闭窗口
pause
