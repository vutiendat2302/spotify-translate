#!/usr/bin/env bash
set -euo pipefail

echo "=== 1. Dừng Spotify và gỡ bản Snap (nếu có) ==="
pkill -x spotify 2>/dev/null || true

if snap list spotify >/dev/null 2>&1; then
  if [ -f "$HOME/snap/spotify/current/.config/spotify/prefs" ] && [ ! -f "$HOME/.config/spotify/prefs" ]; then
    mkdir -p "$HOME/.config/spotify"
    cp "$HOME/snap/spotify/current/.config/spotify/prefs" "$HOME/.config/spotify/prefs"
    echo "Đã sao lưu prefs từ Snap sang ~/.config/spotify/prefs"
  fi
  sudo snap remove spotify
else
  echo "Spotify Snap chưa cài hoặc đã được gỡ."
fi

echo "=== 2. Thêm repository APT chính thức của Spotify ==="
sudo mkdir -p /etc/apt/keyrings
curl -sS https://download.spotify.com/debian/pubkey_5384CE82BA52C83A.asc \
  | sudo gpg --dearmor --yes -o /etc/apt/keyrings/spotify.gpg
echo "deb [signed-by=/etc/apt/keyrings/spotify.gpg] https://repository.spotify.com stable non-free" \
  | sudo tee /etc/apt/sources.list.d/spotify.list >/dev/null

echo "=== 3. Cài đặt spotify-client bản APT ==="
sudo apt-get update
sudo apt-get install -y spotify-client

echo "=== 4. Cấp quyền ghi cho Spicetify ==="
sudo chmod a+wr /usr/share/spotify
sudo chmod a+wr /usr/share/spotify/Apps -R

echo "=== 5. Bật systemd user linger để spotify-on chạy bền khi khóa máy ==="
sudo loginctl enable-linger "$USER" || true

echo ""
echo "HOÀN TẤT CÀI SPOTIFY APT!"
echo "Kiểm tra: $(command -v spotify)"
echo "Bước tiếp theo:"
echo "  1) Mở Spotify bản APT và đăng nhập tài khoản 1 lần (nếu chưa có ~/.config/spotify/prefs)"
echo "  2) Chạy: spicetify backup apply && ST_API_BASE_URL=https://spotify.vtdat.com make -C /home/vutienndat2302/Documents/spotify-translate apply-spicetify"
