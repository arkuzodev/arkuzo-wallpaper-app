const hex = (s) => parseInt(String(s).replace('#', ''), 16);

const effect = VANTA.CLOUDS({
  el: '#bg',
  mouseControls: true,
  touchControls: false,
  gyroControls: false,
  skyColor: 0x68b8d7,
  cloudColor: 0xadc1de,
  cloudShadowColor: 0x183550,
  sunColor: 0xff9919,
  sunGlareColor: 0xff6633,
  sunlightColor: 0xff9933,
  speed: 1
});

let savedSpeed = 1;
const apply = {
  speed: (v) => { savedSpeed = Number(v); effect.setOptions({ speed: savedSpeed }); },
  skyColor: (v) => effect.setOptions({ skyColor: hex(v) }),
  cloudColor: (v) => effect.setOptions({ cloudColor: hex(v) }),
  sunColor: (v) => effect.setOptions({ sunColor: hex(v) })
};

if (window.arkuzo) {
  window.arkuzo.onPause((paused) => {
    effect.setOptions({ speed: paused ? 0 : savedSpeed });
  });
}

if (window.octos && octos.UserOptions) {
  const userOptions = new octos.UserOptions();
  const handle = ({ id, value }) => apply[id]?.(value);
  userOptions.on('change', handle);
  userOptions.on('load', handle);
  userOptions.requestOptions().then((all) => {
    for (const id in all) apply[id]?.(all[id].value);
  }).catch(() => {});
}
