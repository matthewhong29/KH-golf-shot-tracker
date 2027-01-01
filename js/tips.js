/*
 * Tips & drills: what Practice's Drills page shows, the same for everybody, with reasons that hold for any golfer.
 * What each player needs comes from his own numbers: the range plan, the club cards and Home send him to the drill for it.
 * callout: a "from your last session" line computed by GolfCore.sessionCallout
 * (mishits | launch | miss | carry); it's hidden until the player has shot data.
 * search: the YouTube search behind the drill's "Look it up" link, used when it has no video.
 * video: a coach's video of the drill { id (YouTube), title, by (the coach), note }; ids come from
 *   real search results, never made up.
 * art: the drill as 2–4 animated frames, drawn by js/drillart.js (scenes, poses and marks are listed there).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.GolfTips = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  return {
    intro: 'Pick one focus for each practice session and stick with it. Stay with it until that club’s Goals show “On target” two sessions running, then move to the next. Every drill plays its steps as a moving picture, and most have a coach’s video to watch.',
    focus: [
      {
        id: 'contact',
        title: 'Solid contact first',
        why: 'Thin, topped and fat shots cost the most distance. Hitting the ball first, then brushing the ground just after it, fixes most of them.',
        callout: 'mishits',
        drills: [
          { name: 'Towel drill', reps: '2 sets of 10 balls', search: 'golf towel drill behind ball hit ball first',
            video: { id: 'VpySB09vqRE', title: 'Golf Swing Fundamentals: Controlling Low Point and Making Solid Contact', by: 'Tom Patri for Titleist' },
            art: { scene: 'swing', club: 'wedge', props: ['towel'], frames: [{ pose: 'address', cap: 'Towel 4–6 inches behind the ball', marks: ['gap'] }, { pose: 'halfBack', cap: 'Half swing back' }, { pose: 'impact', cap: 'Hit the ball first and miss the towel', marks: ['divot'] }, { pose: 'halfThru', cap: 'Half swing through' }] },
            steps: ['Lay a towel flat about 4–6 inches behind the ball.', 'Make half swings with a 9 iron or PW.', 'Miss the towel and hit the ball first. Touching the towel means the bottom of your swing is too far back.', 'When you miss the towel 5 times in a row, try full swings.'] },
          { name: 'Line drill', reps: '10 practice swings, then 10 balls', search: 'golf line drill ball first contact low point',
            video: { id: 'H1VuPW7-88s', title: 'Golf Line Drill for Better Contact', by: 'Debbie Doniger, LPGA and GOLF Top 100 Teacher' },
            art: { scene: 'swing', club: 'iron', props: ['line'], frames: [{ pose: 'address', cap: 'Ball just on the target side of the line' }, { pose: 'halfBack', cap: 'Half swing back' }, { pose: 'impact', cap: 'Brush the ground after the line', marks: ['brush'] }, { pose: 'halfThru', cap: 'Through to hip high' }] },
            steps: ['Draw a line on the ground, or lay a club across your stance.', 'Put the ball just on the target side of the line.', 'Make practice swings that brush the ground on the target side of the line, never behind it.', 'Hit balls with that same brush.'] },
          { name: 'Feet-together half swings', reps: '15 balls with a 9 iron', search: 'feet together golf drill',
            video: { id: 'fFH73XecQbs', title: 'Feet Together Drill - Improve Balance in the Golf Swing', by: 'Dan Whittaker Golf' },
            art: { scene: 'swing', club: 'iron', stance: 'together', frames: [{ pose: 'address', cap: 'Feet together, ball in the middle' }, { pose: 'halfBack', cap: 'Smooth half swing back, hip high' }, { pose: 'halfThru', cap: 'Hip high through, and stay balanced' }] },
            steps: ['Stand with your feet together and the ball in the middle.', 'Make smooth half swings, hip high to hip high.', 'Stay balanced until the ball lands. If you wobble, swing slower.'] },
          { name: 'Long club off a low tee', reps: '10 teed up, then 5 off the mat', search: 'hybrid fairway wood low tee drill sweep',
            video: { id: 'rqcltJwvozI', title: 'Why You Keep Topping Fairway Woods (It\'s Not What You Think)', by: 'Danny Maude, PGA coach' },
            art: { scene: 'swing', club: 'hybrid', ball: { tee: true }, frames: [{ pose: 'address', cap: 'Hybrid or 5 wood, ball on a low tee' }, { pose: 'top', cap: 'Smooth swing back' }, { pose: 'impact', cap: 'Sweep it off the tee; don’t chop down' }, { pose: 'finish', cap: 'All the way to a full finish' }] },
            steps: ['Tee the ball with your hybrid or 5 wood so it sits about a quarter inch above the grass.', 'Sweep it off the tee with a smooth, shallow swing. Don’t chop down.', 'After 5 good ones, lower the tee, then hit from the mat.'] }
        ]
      },
      {
        id: 'straight',
        title: 'Straighter shots',
        why: 'The ball starts close to where the clubface points as you hit it, so alignment comes first, then a square face, then starting each ball on your line.',
        callout: 'miss',
        drills: [
          { name: 'Alignment sticks', reps: 'Every shot in one block', search: 'alignment sticks golf setup drill',
            video: { id: 'Q8Y44h_MKx0', title: 'Improve Your Aim with these Alignment Stick Drills', by: 'John Kostis for Titleist' },
            art: { scene: 'swing', club: 'iron', props: ['sticks', 'target'], frames: [{ pose: 'address', cap: 'One stick at the target, one along your toes' }, { pose: 'address', cap: 'Feet, hips and shoulders parallel to them', marks: ['parallel'] }, { pose: 'finish', cap: 'Then swing to a full finish at the target' }] },
            steps: ['Lay one stick or club pointing at your target, just outside the ball.', 'Lay a second one along your toes, parallel to the first.', 'Set your feet, hips and shoulders parallel to them before every shot.'] },
          { name: 'Toe up to toe up', reps: '10 swings, then 10 balls with the 7 iron and 5 with a long club', search: 'toe up to toe up golf drill',
            art: { scene: 'swing', club: 'iron', frames: [{ pose: 'address', cap: 'Half swings with a 7 iron' }, { pose: 'halfBack', cap: 'Halfway back, the toe points at the sky', marks: ['toeUp'] }, { pose: 'halfThru', cap: 'Halfway through, the toe points up again', marks: ['toeUp'] }] },
            steps: ['Make half swings with a 7 iron.', 'Halfway back, the toe of the club points at the sky.', 'Halfway through, it points at the sky again.', 'That turn of the clubface is what squares it at impact.'] },
          { name: 'Gate drill for start line', reps: '10 balls with the hybrid or 5 wood, every session', search: 'golf start line gate drill',
            art: { scene: 'swing', club: 'hybrid', props: ['gate', 'target'], frames: [{ pose: 'address', cap: 'Two tees 3 feet ahead, on your target line', marks: ['startLine'] }, { pose: 'halfBack', cap: 'One toe-up rehearsal before each ball', marks: ['toeUp'] }, { pose: 'finish', cap: 'Count the balls that finish within 30 ft', marks: ['startLine'] }] },
            steps: ['Push two tees into the ground about 3 feet in front of the ball, on your target line, a few inches wider than a ball. Hitting off a mat? Set two balls down as the gate, or pick a spot 3 feet ahead.', 'Before each ball, make one slow toe-up-to-toe-up rehearsal swing.', 'Hit 10 with your full routine and start them through the gate. If they start to one side of it, check your aim and your grip first.', 'Count how many finish within 30 ft (10 yds) of the line on the screen, write it down and beat it next time. 5 of 10 is a good first goal.'] }
        ]
      },
      {
        id: 'hands',
        title: 'Hands ahead at impact',
        why: 'When the line below shows your irons launching high, it usually means the hands are behind the ball at impact, adding loft. With your hands slightly ahead of the ball, it flies lower and farther.',
        callout: 'launch',
        drills: [
          { name: 'Punch shots', reps: '10 balls with a 7 iron', search: 'golf punch shot drill hands ahead',
            video: { id: 'JxW8QXkVr_g', title: 'What You Need to Know About the Punch Shot in Golf', by: 'Joe Hallett for Titleist' },
            art: { scene: 'swing', club: 'iron', ball: { x: -6 }, frames: [{ pose: 'address', cap: 'Ball back of center, hands a little ahead', marks: ['handsAhead'] }, { pose: 'punchBack', cap: 'Short backswing, about hip high' }, { pose: 'punchThru', cap: 'Short, low finish; the ball flies low', marks: ['flightLow'] }] },
            steps: ['Put the ball slightly back of center, with your hands a little ahead of it.', 'Make a short backswing, about hip high, and a short, low finish.', 'Keep the flight low. The ball should land and roll.'] },
          { name: 'Impact check in a mirror', reps: '5 holds of 5 seconds, a few days a week', search: 'golf impact position drill flat lead wrist mirror',
            video: { id: 'sMBLbUrXkrE', title: 'SIMPLE LESSON ON IMPROVING IMPACT POSITION - Rick Shiels Quest Golf Academy', by: 'Rick Shiels, PGA professional' },
            art: { scene: 'swing', club: 'iron', props: ['mirror'], frames: [{ pose: 'address', cap: 'Set up facing a mirror' }, { pose: 'impact', cap: 'Move slowly into impact; hold it 5 seconds', marks: ['handsAhead', ['hold', '5 s']] }, { pose: 'halfThru', cap: 'Then slow swings through that position' }] },
            steps: ['Take your setup facing a mirror at home.', 'Move slowly into impact: hands ahead of the ball, lead wrist flat, weight on your front foot.', 'Hold it for 5 seconds and check it in the mirror.', 'Then make slow swings through that position.'] }
        ]
      },
      {
        id: 'turn',
        title: 'Turn your body, not just your arms',
        why: 'Turning your chest back and through gives more power for less effort, and makes contact easier to repeat.',
        drills: [
          { name: 'Towel under both arms', reps: '10 swings without a ball, then 10 balls', search: 'towel under arms golf drill connection',
            video: { id: 'FyU6qjJXk6Y', title: 'Ben Hogan\'s Golf Towel Drill - School of Golf', by: 'Martin Hall, PGA Teacher of the Year, on School of Golf' },
            art: { scene: 'swing', club: 'wedge', frames: [{ pose: 'address', cap: 'Towel tucked under both armpits', marks: ['armTowels'] }, { pose: 'halfBack', cap: 'Arms and chest turn back together', marks: ['armTowels'] }, { pose: 'halfThru', cap: 'Turn through; the towel stays put', marks: ['armTowels'] }] },
            steps: ['Tuck a small towel under both armpits.', 'Make half swings and keep the towel in place.', 'Your arms and chest turn together. If a towel drops, your arms swung away from your chest instead of turning with it.'] },
          { name: 'Cross-arm shoulder turn', reps: '10 slow turns each way, before you hit balls', search: 'cross arm shoulder turn golf drill',
            art: { scene: 'swing', club: 'cross', frames: [{ pose: 'crossAddr', cap: 'Club across your chest, in your posture' }, { pose: 'crossBack', cap: 'Turn back as far as is comfortable; never force it', marks: ['chin'] }, { pose: 'crossThru', cap: 'Turn through until your chest faces the target', marks: ['chest'] }] },
            steps: ['Hold a club across your chest with your arms crossed.', 'Get into your golf posture.', 'Turn back as far as is comfortable, ideally until your front shoulder is under your chin. Let your hips turn too, and never force it.', 'Turn through until your chest faces the target.'] },
          { name: 'Hold your finish for 3 seconds', reps: 'Every shot in one block of 10', search: 'hold your finish golf balance drill',
            video: { id: '0hXNXt94hOI', title: 'THE FOLLOW THROUGH & FINISH POSITION - THE COMPLETE GOLF SWING GUIDE', by: 'Rick Shiels, PGA professional' },
            art: { scene: 'swing', club: 'iron', frames: [{ pose: 'address', cap: 'Your normal swing' }, { pose: 'impact', cap: 'Swing through toward the target' }, { pose: 'finish', cap: 'Belt buckle to the target; hold for 3', marks: ['timer', 'weight'] }] },
            steps: ['After each shot, finish with your belt buckle facing the target.', 'Weight on your front foot, back heel up, balanced.', 'Hold it for a slow count of three before you move.'] }
        ]
      },
      {
        id: 'short',
        title: 'Short game',
        why: 'About half the shots in a round happen on or around the green, and the range screen doesn’t see any of them. It’s where a little practice saves shots fastest.',
        drills: [
          { name: 'Putting ladder', reps: 'Climb the ladder twice', search: 'putting ladder drill',
            video: { id: '_Jd1ldRP1yU', title: 'Ladder Drill - School of Golf', by: 'Katie Detlefsen, LPGA, on School of Golf' },
            art: { scene: 'green', game: 'ladder', feet: [3, 5, 7, 9], frames: [{ step: 1, cap: 'Make the 3-footer to move up' }, { step: 2, cap: 'Then 5 feet' }, { step: 3, cap: 'Then 7 feet. Miss and you try that one again' }, { step: 4, cap: 'Climb all the way to 9 feet' }] },
            steps: ['Put tees at 3, 5, 7 and 9 feet from a hole.', 'Make the 3-footer to move up to 5 feet, and so on.', 'Miss and you stay on that step until you make it.', 'Climb all the way to the top.'] },
          { name: 'Around the world', reps: '3 rounds', search: 'around the world putting drill',
            video: { id: 'IukApU3-Uys', title: 'Dave Pelz - 3 Foot Putting Circle Drill Golf Tip', by: 'Dave Pelz, short-game coach' },
            art: { scene: 'green', game: 'world', frames: [{ step: 0, cap: '6 balls in a circle, 3 feet from the hole' }, { step: 1, cap: 'Make them all in a row. Miss? Start over' }, { step: 2, cap: 'All 6 in a row' }, { step: 3, cap: 'Then move the circle out to 4 feet' }] },
            steps: ['Put 6 balls in a circle, 3 feet around a hole.', 'Make them all in a row.', 'Miss one? Start over.', 'Got all 6? Move the circle out to 4 feet.'] },
          { name: 'Up-and-down game', reps: '2 rounds of 5 balls', search: 'up and down chipping game golf',
            video: { id: 'vjXAIwK6NTs', title: 'Short Game Practice: Can You Shoot 21?', by: 'Dave Phillips for Titleist' },
            art: { scene: 'green', game: 'updown', frames: [{ step: 0, cap: 'Drop 5 balls around a green' }, { step: 1, cap: 'Chip one close' }, { step: 2, cap: 'Putt it out' }, { step: 3, cap: 'In with 2 shots? Count it, and beat your score' }] },
            steps: ['Drop 5 balls in different spots around a green.', 'Chip each one, then putt it out.', 'Count how many you finish in 2 shots or fewer.', 'Beat that score next time.'] }
        ]
      },
      {
        id: 'speed',
        title: 'Speed and distance',
        why: 'Swinging faster is a skill you can train, and knowing how far each club goes helps you pick the right one. After a range session, Your yardages on the Practice tab shows each club’s typical carry.',
        callout: 'carry',
        drills: [
          { name: 'Whoosh drill', reps: '3 sets of 5 swings', search: 'golf whoosh drill swing speed',
            video: { id: 'ra5oa4kzHL4', title: 'Improve your swing speed with the "swoosh drill"', by: 'Piers Ward, PGA professional', note: 'The same idea with an alignment stick' },
            art: { scene: 'swing', club: 'reversed', ballShown: false, frames: [{ pose: 'address', cap: 'Hold the club upside down, below the head' }, { pose: 'top', cap: 'Full swing back' }, { pose: 'halfThru', cap: 'Make the loudest whoosh past the ball', marks: ['whoosh'] }] },
            steps: ['Check no one is near you.', 'Flip a club upside down and hold it just below the head.', 'Make full swings and make the loudest “whoosh” in front of you, past where the ball would be.', 'Then 5 swings from the other side.', 'Then hit 5 balls with your normal swing.'] },
          { name: 'Know your carry', reps: '5 shots per club', search: 'how far should each golf club go juniors',
            video: { id: 'a-BJyJz67uA', title: 'How to Find Your Stock Yardages with Joanna Coe', by: 'Joanna Coe for Titleist' },
            art: { scene: 'range', flags: [['Wedge', 0.24], ['7 iron', 0.55], ['Driver', 0.9]], frames: [{ step: 1, cap: 'Hit 5 shots with each club on Toptracer' }, { step: 2, cap: 'See how far each club carries' }, { step: 3, cap: 'On the course, pick the club that matches' }] },
            steps: ['At the range, hit 5 shots with each club on Toptracer.', 'Take photos of the All shots list and add them: Home, then After the range.', 'Check Your yardages on the Practice tab: the big number is each club’s typical carry, the middle of your solid shots.', 'On the course, pick the club whose typical carry matches the distance.'] },
          { name: 'Wedge ladder', reps: '5 balls at each of 3 swing lengths, PW and SW', search: 'wedge distance control drill clock system',
            art: { scene: 'swing', club: 'wedge', frames: [{ pose: 'halfBack', cap: 'Hands to your hip: your shortest wedge' }, { pose: 'top', cap: 'Then to your shoulder, then a full swing' }, { pose: 'finish', cap: 'Six swings, six distances: note each one' }] },
            steps: ['With your PW, hit 5 with your hands back to hip height, 5 to shoulder height, then 5 full.', 'Do the same with your SW.', 'Mark the short swings when you add the photos, so they don’t count as mis-hits.', 'Now you’ve got six numbers: a club and a swing for six different distances, up to a full pitching wedge.'] }
        ]
      },
      {
        id: 'games',
        title: 'Games to play with friends',
        why: 'Practice is more fun when somebody wins. These games sharpen the shots that matter most.',
        drills: [
          { name: 'Closest to the pin', reps: 'One game to 5 points', search: 'closest to the pin game golf',
            video: { id: '-BU4bdAtK1k', title: 'RICK Vs DANNY WILLETT - NEAREST THE PIN COMP', by: 'Rick Shiels Golf' },
            art: { scene: 'green', game: 'closest', frames: [{ step: 0, cap: 'Everyone hits one ball at the same flag' }, { step: 1, cap: 'See whose ball finished closest' }, { step: 2, cap: 'Closest gets a point. First to 5 wins' }] },
            steps: ['Everyone picks the same flag or target.', 'Each player hits one ball.', 'Closest ball gets a point.', 'First to 5 points wins.'] },
          { name: 'Chipping HORSE', reps: 'One full game', search: 'chipping horse golf game',
            art: { scene: 'horse', frames: [{ step: 0, cap: 'The first player picks a chip shot' }, { step: 1, cap: 'Within a club length? Everyone matches it' }, { step: 2, cap: 'Miss and you get a letter' }, { step: 3, cap: 'Spell HORSE and you’re out' }] },
            steps: ['Like basketball HORSE: the first player picks a chip shot.', 'If it stops within a club length of the hole, everyone else has to match it.', 'Miss and you get a letter.', 'Spell HORSE and you’re out.'] },
          { name: 'Fairway finder', reps: '10 tee shots', search: 'driving range fairway game golf',
            art: { scene: 'swing', club: 'driver', ball: { tee: true }, props: ['target'], frames: [{ pose: 'address', cap: 'Pick two targets 30 yds apart: your fairway' }, { pose: 'top', cap: 'Driver or 3 wood, your full routine' }, { pose: 'finish', cap: 'Within 45 ft on the screen? One fairway' }] },
            steps: ['Pick two targets about 30 yds apart: that’s your fairway.', 'Hit 10 tee shots with your driver or 3 wood, full routine every time.', 'Within 45 ft of your line on the screen counts as a fairway.', 'Beat your score next time, or play a friend.'] }
        ]
      },
      {
        id: 'plan',
        title: 'One-bucket practice plan',
        why: 'A small bucket with a plan beats a big bucket of unplanned swings. Work on one focus each time, and finish with a few “test” shots for the tracker.',
        drills: [
          { name: 'The bucket', reps: 'One small bucket, about 50 balls', search: 'golf practice plan one bucket',
            video: { id: 'W-nm8xfQAiI', title: 'Your Ultimate Driving Range Session', by: 'Rick Shiels for Golf Monthly' },
            art: { scene: 'plan', blocks: [['Warm-up', 10, '10 balls'], ['Drill block', 20, '20 balls'], ['Switch clubs', 20, '20 balls']], frames: [{ step: 0, cap: 'Warm up with 10 half-swing wedges' }, { step: 1, cap: 'Drill block: 20 balls on today’s focus' }, { step: 2, cap: 'Switch clubs every shot, with your routine' }] },
            steps: ['Pick one focus from this page for today.', 'Warm up with 10 half-swing wedges.', 'Drill block: 20 balls on that focus’s drill.', 'Then switch clubs every shot (for example PW, 7 iron, hybrid) with your full routine: pick a target, line up, one practice swing, hit. Take about a minute a ball.', 'Some days, start the drill block with the hybrid while you’re fresh.'] },
          { name: 'Test shots for the tracker', reps: '10 shots', search: 'toptracer range how to see shot data',
            video: { id: 'gRUjsGgeC4Y', title: 'Toptracer Range - How to Get Started', by: 'Toptracer' },
            art: { scene: 'tracker', shots: '10 shots', frames: [{ step: 0, cap: 'Finish with 10 test shots on Toptracer' }, { step: 1, cap: 'Open the All shots screen' }, { step: 2, cap: 'Photograph every row, scrolling if you need to' }] },
            steps: ['Make your last 10 balls a test: a different club and target each ball, with your full routine.', 'Toptracer records every ball, so open the “All shots” screen and photograph the whole list, scrolling if you need to.', 'Add the photos here: Home, then After the range. Mark the balls that were drills or half swings, so they’re kept out of your full-swing numbers.'] },
          { name: 'Carry-zone test', reps: '10 balls with one club', search: 'golf distance control drill same distance',
            art: { scene: 'range', flags: [['Zone', 0.62]], zone: [0.54, 0.7], frames: [{ step: 0, cap: 'Note the club’s zone under Aim for' }, { step: 1, balls: 10, cap: 'Hit 10 at one target, full routine' }, { step: 1, balls: 10, count: '7 of 10', cap: 'Count how many land in the zone' }] },
            steps: ['Note the club’s distance zone under Aim for on the Practice tab.', 'Hit 10 balls at one target with your full routine.', 'Count how many carry into the zone. 7 of 10 meets the goal.'] }
        ]
      }
    ],
    lesson: 'These work best with a second pair of eyes. A lesson or two with a PGA coach can check your grip, setup and turn in person and tell you which focus matters most right now.'
  };
});
