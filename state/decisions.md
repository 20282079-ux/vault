# decisions

- The hip is highest at mid-stance (W.178). The owner's run spec overrides the
  sprint literature's mid-stance trough; the bob's keys put the peak at p 0.095
  and the troughs at the two flights, 0.045 m peak to peak.
- The contact's duration is the sim's own planted span at 240 Hz, not the 60 Hz
  frames (4 frames read 0.067 s for a 0.075 s stance; the owner's gate is
  0.07-0.11 s). The frame count is printed beside it.
- The "front-side crossover" is the frame the swing thigh passes the hip's
  vertical. At that frame the knee's interior angle is 90-110 deg and the shin
  hangs (its vertical drop 0.10 m+). A shin exactly vertical at the thigh's
  vertical is geometrically a straight leg, so "under the knee" is the drop.
- The arms' swing gate (25-40 deg) is unreachable while both hands carry the
  pole at the fixed 0.380 pair: the hand is the arm's end. The gate is left
  red and named rather than moving the carry.
- The plant sits 0.18 m ahead of the leg's own hip. 0.16 passed the 0.12 m
  strike gate but made runcheck's flight gate red; 0.18 keeps runcheck green.
- The glitch checks are the owner's seven as written. The joint-step and
  angle-step limits flag a sprint's real limb speeds (the swing foot 0.31 m a
  frame, the heel snap 40 deg a frame); those lines are named, not "fixed".
- The stage seam's duplicate frame (the run's last drawn frame IS the pole's
  first) reads as a 100% speed drop at run->pole. It is the hand-over's design,
  not a drawn step.
