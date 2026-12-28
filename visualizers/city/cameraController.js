import * as THREE from "three";

export class CameraController {
  #camera;

  /*
   * 曲線を構成する4点
   *
   * previousPoint:
   * 現在区間より1つ前の点
   *
   * currentPoint:
   * 現在の区間の開始点
   *
   * nextPoint:
   * 現在の区間の終了点
   *
   * followingPoint:
   * nextPointの次に向かう点
   */
  #previousPoint = new THREE.Vector3();
  #currentPoint = new THREE.Vector3();
  #nextPoint = new THREE.Vector3();
  #followingPoint = new THREE.Vector3();

  /*
   * 現在区間の進行距離
   */
  #segmentDistance = 0;

  /*
   * 現在区間の曲線長
   */
  #segmentLength = 1;

  /*
   * speedが1のとき、
   * 1フレームで進む基準距離
   */
  #baseDistancePerFrame = 0;

  /*
   * 曲線上の距離とtの対応表
   *
   * Catmull-Rom曲線は、
   * tを等間隔に進めても
   * 実際の移動距離は一定にならない。
   *
   * そのため、曲線を細かく分割して
   * 距離からtを逆算する。
   */
  #arcLengthTable = [];
  #currentPosition = new THREE.Vector3();
  #lookTarget = new THREE.Vector3();

  /*
   * Catmull-Rom計算用の一時ベクトル
   */
  #curveResult = new THREE.Vector3();
  #tempPoint = new THREE.Vector3();

  constructor({
    /*
     * UIから指定するカメラ速度
     *
     * 1:
     * 基準速度
     *
     * 0.5:
     * 半分の速度
     *
     * 2:
     * 2倍の速度
     */
    speed = 1,

    fieldOfView = 45,

    near = 0.1,

    far = 100,

    /*
     * attack時のカット確率
     *
     * 0.01:
     * attackごとに1%
     */
    attackCutProbability = 0.005,

    /*
     * カメラ位置の原点からの距離範囲
     */
    cameraDistanceMin = 1,

    cameraDistanceMax = 12,

    /*
     * 上下角度範囲
     */
    phiMin = 0.7,

    phiMax = 2.2,

    /*
     * 近い点へ移動するときの
     * 基準フレーム数範囲
     */
    nearSegmentFramesMin = 60,

    nearSegmentFramesMax = 120,

    /*
     * 遠い点へ移動するときの
     * 基準フレーム数範囲
     */
    farSegmentFramesMin = 300,

    farSegmentFramesMax = 600,

    /*
     * 連続する点同士の最低距離
     *
     * あまりにも近い点が続くのを防ぐ。
     */
    minimumPointDistance = 1,

    /*
     * 曲線長計算の精度
     *
     * 大きいほど正確だが、
     * 点を更新するときの計算量が増える。
     */
    curveResolution = 80,
  } = {}) {
    this.settings = {
      speed,
      attackCutProbability,
      cameraDistanceMin,
      cameraDistanceMax,
      phiMin,
      phiMax,
      nearSegmentFramesMin,
      nearSegmentFramesMax,
      farSegmentFramesMin,
      farSegmentFramesMax,
      minimumPointDistance,
      curveResolution,
    };

    this.#camera = new THREE.PerspectiveCamera(fieldOfView, 1, near, far);

    /*
     * 最初のA、B、Cを生成する。
     */
    this.#createInitialPath();

    /*
     * AからBまでの曲線情報を生成する。
     */
    this.#prepareSegment();

    /*
     * 初期位置はA。
     */
    this.#currentPosition.copy(this.#currentPoint);

    this.#camera.position.copy(this.#currentPosition);
    this.#camera.lookAt(0, 0, 0);
  }

  get camera3D() {
    return this.#camera;
  }
  update(elapsedTime, deltaTime = 0.016, attack = false) {
    let teleported = false;

    /*
     * attack時は一定確率で
     * ランダムな場所へ瞬間移動する。
     */
    if (attack && Math.random() < this.settings.attackCutProbability) {
      this.#resetPathFromRandomPoint();

      teleported = true;
    }

    /*
     * 瞬間移動したフレームでは
     * 新しいAから移動を開始せず、
     * 正確にAの位置を表示する。
     */
    if (!teleported) {
      this.#updateMovement(deltaTime);
    }

    this.#camera.position.copy(this.#currentPosition);

    /*
     * 注視点は原点付近を
     * わずかに漂う。
     */
    this.#lookTarget.set(
      Math.sin(elapsedTime * 0.2) * 0.25,

      Math.sin(elapsedTime * 0.31) * 0.15,

      Math.sin(elapsedTime * 0.17) * 0.1,
    );

    this.#camera.lookAt(this.#lookTarget);
  }

  /*
   * 通常時の曲線移動
   */
  #updateMovement(deltaTime) {
    /*
     * speedは、1フレームで進む
     * 3次元空間上の距離に掛ける。
     *
     * deltaTime * 60により、
     * 60fps以外でも速度を合わせる。
     */
    let remainingDistance =
      this.#baseDistancePerFrame * this.settings.speed * deltaTime * 60;

    /*
     * 1フレーム内で区間を越える場合に備え、
     * 残り移動距離を次の区間へ持ち越す。
     */
    while (remainingDistance > 0) {
      const distanceToEnd = this.#segmentLength - this.#segmentDistance;

      /*
       * このフレームでは
       * まだBへ到達しない。
       */
      if (remainingDistance < distanceToEnd) {
        this.#segmentDistance += remainingDistance;

        remainingDistance = 0;
      } else {
        /*
         * Bへ到達する。
         */
        this.#segmentDistance = this.#segmentLength;

        remainingDistance -= distanceToEnd;

        this.#currentPosition.copy(this.#nextPoint);

        /*
         * A、B、Cを1つずつずらし、
         * 新しいDを生成する。
         */
        this.#advancePath();

        /*
         * BからCへ向かう
         * 新しい曲線区間を準備する。
         */
        this.#prepareSegment();
      }
    }

    /*
     * 曲線上の累積距離から
     * Catmull-Romのtを求める。
     */
    const t = this.#distanceToCurveT(this.#segmentDistance);
    this.#getCatmullRomPoint(t, this.#currentPosition);
  }

  /*
   * 最初のA、B、Cを生成する。
   */
  #createInitialPath() {
    this.#createRandomPoint(this.#currentPoint);
    this.#createRandomPointAwayFrom(this.#currentPoint, this.#nextPoint);
    this.#createRandomPointAwayFrom(this.#nextPoint, this.#followingPoint);

    /*
     * 最初の区間にはAより前の点がないため、
     * previousPointもAにする。
     *
     * これによりAから自然に動き始める。
     */
    this.#previousPoint.copy(this.#currentPoint);
  }

  /*
   * attackカット後の経路を作り直す。
   */
  #resetPathFromRandomPoint() {
    /*
     * 瞬間移動先を新しいAにする。
     */
    this.#createRandomPoint(this.#currentPoint);

    /*
     * 新しいBを生成する。
     */
    this.#createRandomPointAwayFrom(this.#currentPoint, this.#nextPoint);

    /*
     * 新しいCを生成する。
     */
    this.#createRandomPointAwayFrom(this.#nextPoint, this.#followingPoint);

    /*
     * Aより前の点は存在しないため、
     * previousPointもAにする。
     */
    this.#previousPoint.copy(this.#currentPoint);

    /*
     * 新しいAからBへの曲線を準備する。
     */
    this.#prepareSegment();

    /*
     * カメラをAへ瞬間移動する。
     */
    this.#currentPosition.copy(this.#currentPoint);

    this.#camera.position.copy(this.#currentPosition);
  }

  /*
   * 現在のBへ到達したあと、
   * 点を1つずつ前へずらす。
   *
   * A → previousPoint
   * B → currentPoint
   * C → nextPoint
   * D → followingPoint
   */
  #advancePath() {
    this.#previousPoint.copy(this.#currentPoint);

    this.#currentPoint.copy(this.#nextPoint);

    this.#nextPoint.copy(this.#followingPoint);

    /*
     * 新しいDを生成する。
     */
    this.#createRandomPointAwayFrom(this.#nextPoint, this.#followingPoint);
  }

  /*
   * 現在区間の曲線長と
   * 移動速度を準備する。
   */
  #prepareSegment() {
    this.#segmentDistance = 0;

    this.#buildArcLengthTable();

    this.#segmentLength =
      this.#arcLengthTable[this.#arcLengthTable.length - 1].distance;

    /*
     * 極端に短い曲線に対する安全処理。
     */
    this.#segmentLength = Math.max(this.#segmentLength, 0.0001);

    /*
     * AからBまでの直線距離。
     *
     * これを使って、
     * 近い区間か遠い区間かを判定する。
     */
    const directDistance = this.#currentPoint.distanceTo(this.#nextPoint);

    /*
     * 球内で取り得る距離の目安。
     *
     * 最大距離は、
     * 球の反対側同士で約2倍になる。
     */
    const maximumPossibleDistance = this.settings.cameraDistanceMax * 2;

    const distanceRatio = THREE.MathUtils.clamp(
      directDistance / maximumPossibleDistance,
      0,
      1,
    );

    /*
     * 近い場合のフレーム数範囲。
     */
    const nearFrames = THREE.MathUtils.randInt(
      this.settings.nearSegmentFramesMin,
      this.settings.nearSegmentFramesMax,
    );

    /*
     * 遠い場合のフレーム数範囲。
     */
    const farFrames = THREE.MathUtils.randInt(
      this.settings.farSegmentFramesMin,
      this.settings.farSegmentFramesMax,
    );

    /*
     * 距離に応じて、
     * 近距離用と遠距離用の
     * フレーム数を補間する。
     */
    const segmentFrames = THREE.MathUtils.lerp(
      nearFrames,
      farFrames,
      distanceRatio,
    );

    /*
     * speedが1の場合の、
     * 1フレームあたりの移動距離。
     *
     * UIのspeedは、
     * この距離に掛け算される。
     */
    this.#baseDistancePerFrame =
      this.#segmentLength / Math.max(segmentFrames, 1);
  }

  /*
   * 曲線を細かく分割し、
   * 累積距離とtの対応表を作る。
   */
  #buildArcLengthTable() {
    this.#arcLengthTable.length = 0;

    const resolution = Math.max(10, Math.floor(this.settings.curveResolution));

    let cumulativeDistance = 0;
    this.#getCatmullRomPoint(0, this.#tempPoint);

    let previousSample = this.#tempPoint.clone();

    this.#arcLengthTable.push({
      t: 0,
      distance: 0,
    });

    for (let i = 1; i <= resolution; i += 1) {
      const t = i / resolution;
      this.#getCatmullRomPoint(t, this.#tempPoint);

      cumulativeDistance += previousSample.distanceTo(this.#tempPoint);

      this.#arcLengthTable.push({
        t,
        distance: cumulativeDistance,
      });

      previousSample.copy(this.#tempPoint);
    }
  }

  /*
   * 累積距離から曲線上のtを求める。
   */
  #distanceToCurveT(distance) {
    if (distance <= 0) {
      return 0;
    }

    if (distance >= this.#segmentLength) {
      return 1;
    }

    /*
     * 対応する距離区間を探す。
     */
    for (let i = 1; i < this.#arcLengthTable.length; i += 1) {
      const previous = this.#arcLengthTable[i - 1];

      const current = this.#arcLengthTable[i];

      if (distance <= current.distance) {
        const range = current.distance - previous.distance;

        const ratio = range > 0 ? (distance - previous.distance) / range : 0;

        return THREE.MathUtils.lerp(
          previous.t,
          current.t,
          ratio,
        );
      }
    }

    return 1;
  }

  /*
   * Catmull-Rom曲線上の点を取得する。
   *
   * t = 0:
   * currentPoint
   *
   * t = 1:
   * nextPoint
   *
   * previousPointとfollowingPointは
   * 曲線の向きと接線を決めるために使う。
   */
  #getCatmullRomPoint(t, target) {
    const t2 = t * t;

    const t3 = t2 * t;

    const p0 = this.#previousPoint;

    const p1 = this.#currentPoint;

    const p2 = this.#nextPoint;

    const p3 = this.#followingPoint;

    /*
     * 標準的なCatmull-Rom補間。
     */
    const x =
      0.5 *
      (2 * p1.x +
        (-p0.x + p2.x) * t +
        (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 +
        (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3);

    const y =
      0.5 *
      (2 * p1.y +
        (-p0.y + p2.y) * t +
        (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 +
        (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3);

    const z =
      0.5 *
      (2 * p1.z +
        (-p0.z + p2.z) * t +
        (2 * p0.z - 5 * p1.z + 4 * p2.z - p3.z) * t2 +
        (-p0.z + 3 * p1.z - 3 * p2.z + p3.z) * t3);
    target.set(x, y, z);

    return target;
  }

  /*
   * 原点を中心とした球状空間内に
   * ランダムな点を生成する。
   */
  #createRandomPoint(target) {
    const radius = THREE.MathUtils.randFloat(
      this.settings.cameraDistanceMin,
      this.settings.cameraDistanceMax,
    );

    const theta = Math.random() * Math.PI * 2;

    const phi = THREE.MathUtils.randFloat(
      this.settings.phiMin,
      this.settings.phiMax,
    );

    target.set(
      radius * Math.sin(phi) * Math.cos(theta),

      radius * Math.cos(phi),

      radius * Math.sin(phi) * Math.sin(theta),
    );

    return target;
  }

  /*
   * 指定した点から一定距離以上離れた
   * ランダム点を生成する。
   */
  #createRandomPointAwayFrom(source, target) {
    const maximumAttempts = 30;

    for (let attempt = 0; attempt < maximumAttempts; attempt += 1) {
      this.#createRandomPoint(target);

      if (target.distanceTo(source) >= this.settings.minimumPointDistance) {
        return target;
      }
    }

    /*
     * 条件を満たす点が見つからなくても、
     * 最後に生成した点を使用する。
     */
    return target;
  }
  resize(width, height) {
    this.#camera.aspect = width / height;

    this.#camera.updateProjectionMatrix();
  }
}
