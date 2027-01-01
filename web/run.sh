set -x
echo 'KERNEL=="kvm", GROUP="kvm", MODE="0666", OPTIONS+="static_node=kvm"' | sudo tee /etc/udev/rules.d/99-kvm4all.rules; sudo udevadm control --reload-rules; sudo udevadm trigger --name-match=kvm
export ANDROID_SDK_ROOT=$ANDROID_HOME ANDROID_AVD_HOME=$HOME/.android/avd; mkdir -p $ANDROID_AVD_HOME out; export PATH=$ANDROID_HOME/cmdline-tools/latest/bin:$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator:$PATH
(yes || true) | sdkmanager --licenses > /dev/null 2>&1; (yes || true) | sdkmanager emulator platform-tools "$IMAGE" 2>&1 | tail -1
echo no | avdmanager create avd -n t -k "$IMAGE" -d pixel_6 --force | tail -1
(cd ../$WHICH; npm ci --silent)
for try in 1 2; do
  (emulator -avd t -no-window -no-audio -no-boot-anim -gpu $([ $try = 2 ] && echo swangle_indirect || echo swiftshader_indirect) -memory 4096 -cores 4 -no-snapshot > out/emu-$try.txt 2>&1; echo "emulator ended $?" >> out/emu-$try.txt) &
  timeout 200 adb wait-for-device; for i in $(seq 60); do [ "$(adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = 1 ] && break; sleep 3; done; sleep 10
  adb shell wm size 960x2142; adb shell wm density 360; adb shell cmd uimode night yes; adb shell settings put global window_animation_scale 0; adb shell settings put global transition_animation_scale 0; adb shell settings put global hide_error_dialogs 1
  for p in 7800 7801 7802; do adb reverse tcp:$p tcp:$p; done
  [ -f app/ok ] || { bash ddg.sh > out/app-$try.txt 2>&1 && touch app/ok; }
  TRY=$try timeout 560 node ddg.mjs > out/ddg-$try.txt 2>&1
  grep -q finished out/ddg-$try.txt && break
  adb emu kill; pkill -f qemu-system; sleep 5; tail -c 3000 out/emu-$try.txt > /tmp/x; mv /tmp/x out/emu-$try.txt; sudo dmesg | tail -15 > out/dmesg-$try.txt
done
echo done
