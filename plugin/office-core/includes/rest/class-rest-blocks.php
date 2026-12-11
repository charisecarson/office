<?php
/**
 * REST: календарь и его блоки.
 *
 * @package Office\Core
 */

namespace Office\Core\Rest;

use Office\Core\Blocks as Store;
use Office\Core\Calendar;
use Office\Core\Plan;
use Office\Core\Project_Watch;
use Office\Core\Step_Links;

defined( 'ABSPATH' ) || exit;

/**
 * GET /calendar, GET /calendar/today, GET /calendar/pool, GET /calendar/projects, POST /blocks, PATCH/DELETE /blocks/{id}, POST /blocks/{id}/done, POST /blocks/reorder,
 * GET /nodes/{id}/blocks. Всё только для office_manage: клиентам календарь закрыт целиком (DECISIONS № 414).
 * Даты проверяет хранилище, а не схема аргументов: формат — ГГГГ-ММ-ДД.
 */
final class Blocks extends Base {

	/**
	 * Регистрирует маршруты.
	 */
	public function register(): void {
		$date     = array( 'type' => 'string' );
		$nullable = static fn( string $type ) => array( 'type' => array( $type, 'null' ) );
		$fields   = array(
			'day'          => $date,
			'day_end'      => $nullable( 'string' ),
			'start_min'    => $nullable( 'integer' ),
			'duration_min' => $nullable( 'integer' ),
			'day_times'    => $nullable( 'object' ),
			'repeat_kind'  => $nullable( 'string' ),
			'repeat_n'     => $nullable( 'integer' ),
			'repeat_days'  => $nullable( 'integer' ),
			'repeat_until' => $nullable( 'string' ),
		);
		$scope    = array(
			'scope' => array(
				'type' => 'string',
				'enum' => array( 'one', 'series' ),
			),
			'date'  => $date,
		);

		register_rest_route(
			self::NS,
			'/calendar',
			array(
				'methods'             => \WP_REST_Server::READABLE,
				'callback'            => array( $this, 'range' ),
				'permission_callback' => array( $this, 'can_manage' ),
				'args'                => array(
					'from' => $date + array( 'required' => true ),
					'to'   => $date + array( 'required' => true ),
				),
			)
		);

		register_rest_route(
			self::NS,
			'/calendar/today',
			array(
				'methods'             => \WP_REST_Server::READABLE,
				'callback'            => static fn() => rest_ensure_response( Calendar::today_data( get_current_user_id() ) ),
				'permission_callback' => array( $this, 'can_manage' ),
			)
		);

		register_rest_route(
			self::NS,
			'/calendar/planned',
			array(
				'methods'             => \WP_REST_Server::READABLE,
				'callback'            => static fn() => rest_ensure_response( Store::planned_nodes( get_current_user_id() ) ),
				'permission_callback' => array( $this, 'can_manage' ),
			)
		);

		register_rest_route(
			self::NS,
			'/calendar/pool',
			array(
				'methods'             => \WP_REST_Server::READABLE,
				'callback'            => array( $this, 'pool' ),
				'permission_callback' => array( $this, 'can_manage' ),
				'args'                => array(
					'project' => array( 'type' => 'string' ),
					'status'  => array( 'type' => 'string' ),
				),
			)
		);

		register_rest_route(
			self::NS,
			'/calendar/projects',
			array(
				'methods'             => \WP_REST_Server::READABLE,
				'callback'            => static fn() => rest_ensure_response( Project_Watch::state( get_current_user_id() ) ),
				'permission_callback' => array( $this, 'can_manage' ),
			)
		);

		register_rest_route(
			self::NS,
			'/blocks',
			array(
				'methods'             => \WP_REST_Server::CREATABLE,
				'callback'            => array( $this, 'create' ),
				'permission_callback' => array( $this, 'can_manage' ),
				'args'                => array(
					'node_id' => array(
						'type'    => 'integer',
						'minimum' => 1,
					),
					'item_id' => array(
						'type'    => 'integer',
						'minimum' => 1,
					),
					'step'    => array(
						'type'      => 'string',
						'maxLength' => 64,
						'pattern'   => '^[1-9][0-9]{0,9}\\.(?:[a-z0-9]{4,16}\\.[a-z0-9]{4,16}|pm:(?:p:[a-z0-9][a-z0-9_-]{2,23}|t:\\d{8}:[a-zA-Z0-9_-]{1,24}|a:\\d{8}:(?:post|m1|m7):[a-z0-9][a-z0-9_-]{2,23}))(?:@[a-z0-9-]{1,30})?$',
					),
					'day'     => $date + array( 'required' => true ),
				) + $fields,
			)
		);

		register_rest_route(
			self::NS,
			'/blocks/reorder',
			array(
				'methods'             => \WP_REST_Server::CREATABLE,
				'callback'            => array( $this, 'reorder' ),
				'permission_callback' => array( $this, 'can_manage' ),
				'args'                => array(
					'day' => $date + array( 'required' => true ),
					'ids' => array(
						'type'     => 'array',
						'required' => true,
						'minItems' => 1,
						'maxItems' => Store::TARGET_MAX,
						'items'    => array(
							'type'    => 'integer',
							'minimum' => 1,
						),
					),
				),
			)
		);

		register_rest_route(
			self::NS,
			'/blocks/(?P<id>\d+)',
			array(
				'args' => array( 'id' => self::id_arg() ),
				array(
					'methods'             => 'PATCH',
					'callback'            => array( $this, 'update' ),
					'permission_callback' => array( $this, 'can_manage' ),
					'args'                => $fields + $scope,
				),
				array(
					'methods'             => \WP_REST_Server::DELETABLE,
					'callback'            => array( $this, 'delete' ),
					'permission_callback' => array( $this, 'can_manage' ),
					'args'                => $scope,
				),
			)
		);

		register_rest_route(
			self::NS,
			'/blocks/(?P<id>\d+)/done',
			array(
				'methods'             => \WP_REST_Server::CREATABLE,
				'callback'            => array( $this, 'done' ),
				'permission_callback' => array( $this, 'can_manage' ),
				'args'                => array(
					'id'     => self::id_arg(),
					'date'   => $date,
					'done'   => array(
						'type'    => 'boolean',
						'default' => true,
					),
					'finish' => array( 'type' => 'boolean' ),
				),
			)
		);

		register_rest_route(
			self::NS,
			'/nodes/(?P<id>\d+)/blocks',
			array(
				'methods'             => \WP_REST_Server::READABLE,
				'callback'            => array( $this, 'for_node' ),
				'permission_callback' => array( $this, 'can_manage' ),
				'args'                => array( 'id' => self::id_arg() ),
			)
		);
	}

	/**
	 * Дни диапазона с блоками и сроками и список «Не сделано».
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function range( \WP_REST_Request $request ) {
		return self::respond( Calendar::range( get_current_user_id(), $request['from'], $request['to'] ) );
	}

	/**
	 * «Не распределено». Фильтры: `project` — id проекта или `items` (только дела), `status` — статусы через запятую.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function pool( \WP_REST_Request $request ) {
		$project = (string) $request['project'];
		if ( '' !== $project && 'items' !== $project && ! ctype_digit( $project ) ) {
			return new \WP_Error( 'office_bad_filter', 'Фильтр: проект или «только дела».', array( 'status' => 400 ) );
		}
		$status = array_filter( array_map( 'trim', explode( ',', (string) $request['status'] ) ) );
		return self::respond( Calendar::pool( get_current_user_id(), $project, $status ) );
	}

	/**
	 * Блоки задачи для её экрана. Архивная или чужая задача — 404.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function for_node( \WP_REST_Request $request ) {
		$node = self::readable_node( (int) $request['id'] );
		if ( is_wp_error( $node ) ) {
			return $node;
		}
		if ( $node['depth'] < 2 ) {
			return new \WP_Error( 'office_bad_block', 'В календарь ставятся задачи и подзадачи.', array( 'status' => 400 ) );
		}
		return self::respond( Store::for_node( get_current_user_id(), $node['id'] ) );
	}

	/**
	 * Новый блок.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function create( \WP_REST_Request $request ) {
		$fields = self::fields( $request ) + array(
			'node_id' => $request['node_id'],
			'item_id' => $request['item_id'],
		);
		$step   = (string) $request['step'];
		$made   = false;
		if ( '' !== $step ) {
			if ( $fields['node_id'] || $fields['item_id'] ) {
				return new \WP_Error( 'office_bad_block', 'Блок ставится на шаг, задачу или дело: нужно одно из трёх.', array( 'status' => 400 ) );
			}
			$item = Step_Links::item_for( get_current_user_id(), $step );
			if ( is_wp_error( $item ) ) {
				return $item;
			}
			$fields['item_id'] = $item['id'];
			$made              = $item['created'];
		}
		$block  = Store::create( get_current_user_id(), $fields );
		if ( is_wp_error( $block ) ) {
			if ( $made ) {
				Plan::delete( get_current_user_id(), (int) $fields['item_id'] );
			}
			return $block;
		}
		$response = rest_ensure_response( $block );
		$response->set_status( 201 );
		return $response;
	}

	/**
	 * Правка блока; у повтора — с `scope` и датой повтора.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function update( \WP_REST_Request $request ) {
		return self::respond( Store::update( get_current_user_id(), (int) $request['id'], self::fields( $request ), $request['scope'], $request['date'] ) );
	}

	/**
	 * Убрать блок из календаря; у повтора — один день или всю серию.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function delete( \WP_REST_Request $request ) {
		return self::respond( Store::delete( get_current_user_id(), (int) $request['id'], $request['scope'], $request['date'] ) );
	}

	/**
	 * Отметка блока или одного дня повтора.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function done( \WP_REST_Request $request ) {
		$finish = $request->get_param( 'finish' );
		return self::respond( Store::mark( get_current_user_id(), (int) $request['id'], $request['date'], (bool) $request['done'], null === $finish ? null : (bool) $finish ) );
	}

	/**
	 * Порядок блоков без времени в дне.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function reorder( \WP_REST_Request $request ) {
		return self::respond( Store::reorder( get_current_user_id(), $request['day'], (array) $request['ids'] ) );
	}

	/**
	 * Поля блока, присланные в запросе: ключ есть — поле меняется, null — очищается.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return array<string,mixed>
	 */
	private static function fields( \WP_REST_Request $request ): array {
		$out = array();
		foreach ( Store::FIELDS as $key ) {
			if ( $request->has_param( $key ) ) {
				$out[ $key ] = $request->get_param( $key );
			}
		}
		return $out;
	}

	/**
	 * Ответ или ошибка.
	 *
	 * @param mixed $result Результат хранилища.
	 * @return \WP_REST_Response|\WP_Error
	 */
	private static function respond( $result ) {
		return is_wp_error( $result ) ? $result : rest_ensure_response( $result );
	}
}
