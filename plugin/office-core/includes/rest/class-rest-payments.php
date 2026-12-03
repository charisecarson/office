<?php
/**
 * REST: оплаты по этапам проекта.
 *
 * @package Office\Core
 */

namespace Office\Core\Rest;

use Office\Core\Payments as Store;
use Office\Core\Text;

defined( 'ABSPATH' ) || exit;

/**
 * GET/POST /projects/{id}/payments, POST /projects/{id}/payments/reorder, PATCH/DELETE /payments/{id}. Всё только для
 * office_manage: клиентам оплаты закрыты (DECISIONS № 444, 480). Каждый ответ — состояние блока: items, received, total, today.
 */
final class Payments extends Base {

	/**
	 * Регистрирует маршруты.
	 */
	public function register(): void {
		$fields = array(
			'title'   => array(
				'type'              => 'string',
				'minLength'         => 1,
				'maxLength'         => Store::TITLE_MAX * 2,
				'sanitize_callback' => static fn( $value ) => Text::line( $value ),
				'validate_callback' => 'rest_validate_request_arg',
			),
			'amount'  => array(
				'type'    => 'integer',
				'minimum' => 1,
				'maximum' => Store::AMOUNT_MAX,
			),
			'due_on'  => array( 'type' => array( 'string', 'null' ) ),
			'state'   => array(
				'type' => 'string',
				'enum' => Store::STATES,
			),
			'paid_on' => array( 'type' => array( 'string', 'null' ) ),
		);

		register_rest_route(
			self::NS,
			'/projects/(?P<id>\d+)/payments',
			array(
				'args' => array( 'id' => self::id_arg() ),
				array(
					'methods'             => \WP_REST_Server::READABLE,
					'callback'            => array( $this, 'index' ),
					'permission_callback' => array( $this, 'can_manage' ),
				),
				array(
					'methods'             => \WP_REST_Server::CREATABLE,
					'callback'            => array( $this, 'create' ),
					'permission_callback' => array( $this, 'can_manage' ),
					'args'                => array_merge(
						$fields,
						array(
							'title'  => $fields['title'] + array( 'required' => true ),
							'amount' => $fields['amount'] + array( 'required' => true ),
						)
					),
				),
			)
		);

		register_rest_route(
			self::NS,
			'/projects/(?P<id>\d+)/payments/reorder',
			array(
				'methods'             => \WP_REST_Server::CREATABLE,
				'callback'            => array( $this, 'reorder' ),
				'permission_callback' => array( $this, 'can_manage' ),
				'args'                => array(
					'id'  => self::id_arg(),
					'ids' => array(
						'type'              => 'array',
						'required'          => true,
						'minItems'          => 1,
						'maxItems'          => Store::MAX,
						'items'             => array(
							'type'    => 'integer',
							'minimum' => 1,
						),
						'validate_callback' => 'rest_validate_request_arg',
						'sanitize_callback' => 'rest_sanitize_request_arg',
					),
				),
			)
		);

		register_rest_route(
			self::NS,
			'/payments/(?P<id>\d+)',
			array(
				'args' => array( 'id' => self::id_arg() ),
				array(
					'methods'             => 'PATCH',
					'callback'            => array( $this, 'update' ),
					'permission_callback' => array( $this, 'can_manage' ),
					'args'                => $fields,
				),
				array(
					'methods'             => \WP_REST_Server::DELETABLE,
					'callback'            => array( $this, 'delete' ),
					'permission_callback' => array( $this, 'can_manage' ),
				),
			)
		);
	}

	/**
	 * Состояние блока.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function index( \WP_REST_Request $request ) {
		$project = self::project_node( (int) $request['id'], false );
		return is_wp_error( $project ) ? $project : rest_ensure_response( Store::for_project( $project['id'] ) );
	}

	/**
	 * Новый этап.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function create( \WP_REST_Request $request ) {
		$project = self::project_node( (int) $request['id'] );
		if ( is_wp_error( $project ) ) {
			return $project;
		}
		$values = $this->values( $request, array() );
		if ( is_wp_error( $values ) ) {
			return $values;
		}
		$result = Store::create( $project['id'], $values );
		if ( is_wp_error( $result ) ) {
			return $result;
		}
		$response = rest_ensure_response( $result );
		$response->set_status( 201 );
		return $response;
	}

	/**
	 * Правка этапа.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function update( \WP_REST_Request $request ) {
		$row = $this->writable( (int) $request['id'] );
		if ( is_wp_error( $row ) ) {
			return $row;
		}
		$values = $this->values( $request, $row );
		if ( is_wp_error( $values ) ) {
			return $values;
		}
		$result = Store::update( $row, $values );
		return is_wp_error( $result ) ? $result : rest_ensure_response( $result );
	}

	/**
	 * Удаление этапа.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function delete( \WP_REST_Request $request ) {
		$row = $this->writable( (int) $request['id'] );
		if ( is_wp_error( $row ) ) {
			return $row;
		}
		$result = Store::delete( $row );
		return is_wp_error( $result ) ? $result : rest_ensure_response( $result );
	}

	/**
	 * Новый порядок.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function reorder( \WP_REST_Request $request ) {
		$project = self::project_node( (int) $request['id'] );
		if ( is_wp_error( $project ) ) {
			return $project;
		}
		$result = Store::reorder( $project['id'], array_map( 'intval', (array) $request['ids'] ) );
		return is_wp_error( $result ) ? $result : rest_ensure_response( $result );
	}

	/**
	 * Поля запроса поверх прежних значений, с проверкой.
	 *
	 * @param \WP_REST_Request    $request Запрос.
	 * @param array<string,mixed> $base    Этап до правки; для нового — пусто.
	 * @return array<string,mixed>|\WP_Error
	 */
	private function values( \WP_REST_Request $request, array $base ) {
		$fields = array();
		foreach ( array( 'title', 'amount', 'state' ) as $key ) {
			if ( null !== $request->get_param( $key ) ) {
				$fields[ $key ] = $request->get_param( $key );
			}
		}
		// Срок и дату оплаты можно очистить: null — «убрать», отсутствие ключа — «не менять».
		foreach ( array( 'due_on', 'paid_on' ) as $key ) {
			if ( $request->has_param( $key ) ) {
				$fields[ $key ] = $request->get_param( $key );
			}
		}
		if ( isset( $fields['title'] ) ) {
			$check = self::check_line( (string) $fields['title'], Store::TITLE_MAX, 'Название этапа' );
			if ( is_wp_error( $check ) ) {
				return $check;
			}
		}
		return Store::merge( $fields, $base );
	}

	/**
	 * Этап, в который можно писать: есть и проект не в архиве.
	 *
	 * @param int $id Этап.
	 * @return array<string,mixed>|\WP_Error
	 */
	private function writable( int $id ) {
		$row = Store::row( $id );
		if ( ! $row ) {
			return self::not_found( 'Этап не найден. Обнови страницу.' );
		}
		$project = self::project_node( $row['project_id'] );
		return is_wp_error( $project ) ? $project : $row;
	}
}
